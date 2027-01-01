// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint32, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

interface IQuietConfidentialToken {
    function confidentialTransferFrom(address from, address to, euint64 amount)
        external returns (euint64 transferred);
    function confidentialTransfer(address to, euint64 amount)
        external returns (euint64 transferred);
}

/**
 * @title QuietPool
 * @notice Private group collection. Contribution amounts and aggregate stay encrypted.
 * The only public reveal is whether the target was met by at least three distinct
 * contributing wallet addresses.
 */
contract QuietPool is ZamaMultiChainConfig {
    enum Outcome { PENDING, TARGET_MET, TARGET_NOT_MET }

    error InvalidTarget();
    error InvalidDeadline();
    error InvalidToken();
    error NotOpen();
    error AlreadyFinalized();
    error AlreadyClaimed();
    error NotContributor();
    error NotOrganiser();
    error NoRefund();

    address public immutable organiser;
    IQuietConfidentialToken public immutable token;
    uint64 public immutable target;
    uint64 public immutable deadline;

    euint64 private encryptedTotal;
    euint32 private encryptedContributorCount;
    mapping(address => bool) public contributed;
    mapping(address => euint64) private contributionAmounts;
    mapping(address => bool) public claimed;
    Outcome public outcome;
    bool public finalizationRequested;
    ebool private successHandle;

    event ContributionAccepted(address indexed contributor);
    event FinalizationRequested(uint256 indexed requestId);
    event Finalized(Outcome outcome);
    event Withdrawn(address indexed organiser);
    event Refunded(address indexed contributor);

    constructor(address tokenAddress, uint64 targetAmount, uint64 deadlineTimestamp) {
        if (tokenAddress == address(0)) revert InvalidToken();
        if (targetAmount == 0) revert InvalidTarget();
        if (deadlineTimestamp <= block.timestamp) revert InvalidDeadline();
        organiser = msg.sender;
        token = IQuietConfidentialToken(tokenAddress);
        target = targetAmount;
        deadline = deadlineTimestamp;
        encryptedTotal = FHE.asEuint64(0);
        encryptedContributorCount = FHE.asEuint32(0);
        FHE.allowThis(encryptedTotal);
        FHE.allowThis(encryptedContributorCount);
    }

    function contribute(externalEuint64 amount, bytes calldata proof) external {
        if (outcome != Outcome.PENDING || block.timestamp >= deadline) revert NotOpen();
        if (contributed[msg.sender]) revert AlreadyClaimed();

        euint64 imported = FHE.fromExternal(amount, proof);
        FHE.allowTransient(imported, address(token));
        euint64 actual = token.confidentialTransferFrom(msg.sender, address(this), imported);
        encryptedTotal = FHE.add(encryptedTotal, actual);
        FHE.allowThis(encryptedTotal);

        ebool isPositive = FHE.gt(actual, FHE.asEuint64(0));
        euint32 increment = FHE.select(isPositive, FHE.asEuint32(1), FHE.asEuint32(0));
        encryptedContributorCount = FHE.add(encryptedContributorCount, increment);
        FHE.allowThis(encryptedContributorCount);

        contributed[msg.sender] = true;
        contributionAmounts[msg.sender] = actual;
        FHE.allowThis(contributionAmounts[msg.sender]);
        emit ContributionAccepted(msg.sender);
    }

    function finalize() external {
        if (outcome != Outcome.PENDING || finalizationRequested) revert AlreadyFinalized();
        if (block.timestamp < deadline) revert NotOpen();
        finalizationRequested = true;

        ebool targetReached = FHE.ge(encryptedTotal, FHE.asEuint64(target));
        ebool enoughContributors = FHE.ge(encryptedContributorCount, FHE.asEuint32(3));
        ebool success = FHE.and(targetReached, enoughContributors);
        successHandle = FHE.makePubliclyDecryptable(success);
        FHE.allowThis(successHandle);
        emit FinalizationRequested(0);
    }

    // The client obtains the public plaintext and KMS proof from the Zama SDK.
    // Only the stored handle can be revealed; caller-supplied handles are never trusted.
    function getSuccessHandle() external view returns (ebool) {
        return successHandle;
    }

    function revealOutcome(
        bool cleartext,
        bytes32[] calldata handlesList,
        bytes calldata abiEncodedCleartexts,
        bytes calldata decryptionProof
    ) external {
        if (outcome != Outcome.PENDING || !finalizationRequested) revert AlreadyFinalized();
        bytes32[] memory expectedHandles = new bytes32[](1);
        expectedHandles[0] = ebool.unwrap(successHandle);
        if (handlesList.length != 1 || handlesList[0] != expectedHandles[0]) revert NoRefund();
        if (keccak256(abiEncodedCleartexts) != keccak256(abi.encode(cleartext))) revert NoRefund();
        FHE.checkSignatures(expectedHandles, abiEncodedCleartexts, decryptionProof);
        outcome = cleartext ? Outcome.TARGET_MET : Outcome.TARGET_NOT_MET;
        emit Finalized(outcome);
    }

    function withdraw() external {
        if (msg.sender != organiser) revert NotOrganiser();
        if (outcome != Outcome.TARGET_MET) revert NoRefund();
        if (claimed[msg.sender]) revert AlreadyClaimed();
        claimed[msg.sender] = true;
        euint64 amount = encryptedTotal;
        FHE.allowTransient(amount, address(token));
        token.confidentialTransfer(organiser, amount);
        emit Withdrawn(organiser);
    }

    function claimRefund() external {
        if (outcome != Outcome.TARGET_NOT_MET) revert NoRefund();
        if (!contributed[msg.sender]) revert NotContributor();
        if (claimed[msg.sender]) revert AlreadyClaimed();
        claimed[msg.sender] = true;
        euint64 amount = contributionAmounts[msg.sender];
        FHE.allowTransient(amount, address(token));
        token.confidentialTransfer(msg.sender, amount);
        emit Refunded(msg.sender);
    }
}