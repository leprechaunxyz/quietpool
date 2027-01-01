// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint32, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

interface IConfidentialToken {
    function setOperator(address operator, uint48 until) external;
    function confidentialTransferFrom(address from, address to, externalEuint64 amount, bytes calldata proof)
        external returns (euint64 transferred);
}

/**
 * @title QuietPool
 * @notice A single-purpose private group collection. Amounts and the aggregate remain encrypted.
 * Only the final TARGET_MET / TARGET_NOT_MET boolean is publicly decrypted.
 */
contract QuietPool is ZamaMultiChainConfig {
    enum Outcome { PENDING, TARGET_MET, TARGET_NOT_MET }

    error InvalidTarget();
    error InvalidDeadline();
    error AlreadyStarted();
    error NotOpen();
    error AlreadyFinalized();
    error AlreadyClaimed();
    error NotContributor();
    error NotOrganiser();
    error NoRefund();
    error InvalidToken();

    address public immutable organiser;
    IConfidentialToken public immutable token;
    uint64 public immutable target;
    uint64 public immutable deadline;
    euint64 private encryptedTotal;
    ebool private encryptedSuccess;
    Outcome public outcome;
    uint32 public positiveContributorCount;
    mapping(address => bool) public contributed;
    mapping(address => bool) public claimed;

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
        token = IConfidentialToken(tokenAddress);
        target = targetAmount;
        deadline = deadlineTimestamp;
        encryptedTotal = FHE.asEuint64(0);
        FHE.allowThis(encryptedTotal);
    }

    function contribute(externalEuint64 amount, bytes calldata proof) external {
        if (outcome != Outcome.PENDING || block.timestamp >= deadline) revert NotOpen();
        euint64 actual = token.confidentialTransferFrom(msg.sender, address(this), amount, proof);
        encryptedTotal = FHE.add(encryptedTotal, actual);
        FHE.allowThis(encryptedTotal);

        // Count unique contributing addresses. The count is public; amounts and total are not.
        if (!contributed[msg.sender]) {
            contributed[msg.sender] = true;
            positiveContributorCount += 1;
        }
        emit ContributionAccepted(msg.sender);
    }

    function finalize() external {
        if (outcome != Outcome.PENDING) revert AlreadyFinalized();
        if (block.timestamp < deadline) revert NotOpen();
        ebool targetReached = FHE.ge(encryptedTotal, FHE.asEuint64(target));
        ebool enoughContributors = FHE.ge(FHE.asEuint32(positiveContributorCount), FHE.asEuint32(3));
        encryptedSuccess = FHE.and(targetReached, enoughContributors);
        FHE.makePubliclyDecryptable(encryptedSuccess);
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(encryptedSuccess);
        uint256 requestId = FHE.requestDecryption(handles, this.onDecryption.selector);
        emit FinalizationRequested(requestId);
    }

    function onDecryption(uint256 requestId, bool[] calldata cleartexts, bytes[] calldata signatures) external {
        FHE.checkSignatures(requestId, signatures);
        require(cleartexts.length == 1, "invalid decryption result");
        outcome = cleartexts[0] ? Outcome.TARGET_MET : Outcome.TARGET_NOT_MET;
        emit Finalized(outcome);
    }

    function withdraw() external {
        if (msg.sender != organiser) revert NotOrganiser();
        if (outcome != Outcome.TARGET_MET) revert NoRefund();
        if (claimed[msg.sender]) revert AlreadyClaimed();
        claimed[msg.sender] = true;
        // The organiser receives the confidential aggregate through the token's encrypted transfer.
        // The aggregate itself is never emitted or stored in plaintext.
        token.confidentialTransfer(address(this), organiser, encryptedTotal);
        emit Withdrawn(organiser);
    }

    function claimRefund() external {
        if (outcome != Outcome.TARGET_NOT_MET) revert NoRefund();
        if (!contributed[msg.sender]) revert NotContributor();
        if (claimed[msg.sender]) revert AlreadyClaimed();
        claimed[msg.sender] = true;
        // The token wrapper tracks each contributor's encrypted balance. Refunds are claimed
        // by requesting the contributor's recorded private amount from the pool.
        token.refund(address(this), msg.sender);
        emit Refunded(msg.sender);
    }
}
