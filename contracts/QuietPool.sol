// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint32, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

interface IQuietConfidentialToken {
    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64 transferred);
    function confidentialTransfer(address to, euint64 amount) external returns (euint64 transferred);
}

/**
 * @title QuietPool
 * @notice One shared deployment stores independent private collections.
 * Each collection has its own organiser, target, deadline, encrypted total,
 * encrypted positive-contributor count, outcome, withdrawal and refund state.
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
    error UnknownCollection();

    struct Collection {
        address organiser;
        uint64 target;
        uint64 deadline;
        euint64 encryptedTotal;
        euint32 encryptedContributorCount;
        Outcome outcome;
        bool finalizationRequested;
        bool withdrawn;
        ebool successHandle;
    }

    IQuietConfidentialToken public immutable token;
    uint256 public collectionCount;
    mapping(uint256 => Collection) private collections;
    mapping(uint256 => mapping(address => bool)) public contributed;
    mapping(uint256 => mapping(address => bool)) public claimed;
    mapping(uint256 => mapping(address => euint64)) private contributionAmounts;

    event CollectionCreated(uint256 indexed collectionId, address indexed organiser, uint64 target, uint64 deadline);
    event ContributionAccepted(uint256 indexed collectionId, address indexed contributor);
    event FinalizationRequested(uint256 indexed collectionId);
    event Finalized(uint256 indexed collectionId, Outcome outcome);
    event Withdrawn(uint256 indexed collectionId, address indexed organiser);
    event Refunded(uint256 indexed collectionId, address indexed contributor);

    constructor(address tokenAddress) {
        if (tokenAddress == address(0)) revert InvalidToken();
        token = IQuietConfidentialToken(tokenAddress);
    }

    function createCollection(uint64 targetAmount, uint64 deadlineTimestamp) external returns (uint256 collectionId) {
        if (targetAmount == 0) revert InvalidTarget();
        if (deadlineTimestamp <= block.timestamp) revert InvalidDeadline();
        collectionId = ++collectionCount;
        Collection storage c = collections[collectionId];
        c.organiser = msg.sender;
        c.target = targetAmount;
        c.deadline = deadlineTimestamp;
        c.encryptedTotal = FHE.asEuint64(0);
        c.encryptedContributorCount = FHE.asEuint32(0);
        FHE.allowThis(c.encryptedTotal);
        FHE.allowThis(c.encryptedContributorCount);
        emit CollectionCreated(collectionId, msg.sender, targetAmount, deadlineTimestamp);
    }

    function getCollection(uint256 collectionId) external view returns (
        address organiser, uint64 target, uint64 deadline, Outcome result,
        bool finalizationRequested, bool withdrawn
    ) {
        Collection storage c = collections[collectionId];
        if (c.organiser == address(0)) revert UnknownCollection();
        return (c.organiser, c.target, c.deadline, c.outcome, c.finalizationRequested, c.withdrawn);
    }

    function contribute(uint256 collectionId, externalEuint64 amount, bytes calldata proof) external {
        Collection storage c = collections[collectionId];
        if (c.organiser == address(0)) revert UnknownCollection();
        if (c.outcome != Outcome.PENDING || block.timestamp >= c.deadline) revert NotOpen();
        if (contributed[collectionId][msg.sender]) revert AlreadyClaimed();

        euint64 imported = FHE.fromExternal(amount, proof);
        FHE.allowTransient(imported, address(token));
        euint64 actual = token.confidentialTransferFrom(msg.sender, address(this), imported);
        c.encryptedTotal = FHE.add(c.encryptedTotal, actual);
        FHE.allowThis(c.encryptedTotal);

        ebool isPositive = FHE.gt(actual, FHE.asEuint64(0));
        euint32 increment = FHE.select(isPositive, FHE.asEuint32(1), FHE.asEuint32(0));
        c.encryptedContributorCount = FHE.add(c.encryptedContributorCount, increment);
        FHE.allowThis(c.encryptedContributorCount);

        contributed[collectionId][msg.sender] = true;
        contributionAmounts[collectionId][msg.sender] = actual;
        FHE.allowThis(contributionAmounts[collectionId][msg.sender]);
        FHE.allow(contributionAmounts[collectionId][msg.sender], msg.sender);
        emit ContributionAccepted(collectionId, msg.sender);
    }

    /// @notice Returns only the caller's own encrypted contribution handle.
    /// @dev The contributor receives ACL access in contribute() and must use the Zama
    ///      SDK's user-authorized decryptValues flow to reveal this value to themselves.
    function getMyContributionHandle(uint256 collectionId) external view returns (euint64) {
        Collection storage c = collections[collectionId];
        if (c.organiser == address(0)) revert UnknownCollection();
        if (!contributed[collectionId][msg.sender]) revert NotContributor();
        return contributionAmounts[collectionId][msg.sender];
    }

    function finalize(uint256 collectionId) external {
        Collection storage c = collections[collectionId];
        if (c.organiser == address(0)) revert UnknownCollection();
        if (c.outcome != Outcome.PENDING || c.finalizationRequested) revert AlreadyFinalized();
        if (block.timestamp < c.deadline) revert NotOpen();
        c.finalizationRequested = true;
        ebool targetReached = FHE.ge(c.encryptedTotal, FHE.asEuint64(c.target));
        ebool enoughContributors = FHE.ge(c.encryptedContributorCount, FHE.asEuint32(3));
        ebool success = FHE.and(targetReached, enoughContributors);
        c.successHandle = FHE.makePubliclyDecryptable(success);
        FHE.allowThis(c.successHandle);
        emit FinalizationRequested(collectionId);
    }

    function getSuccessHandle(uint256 collectionId) external view returns (ebool) {
        Collection storage c = collections[collectionId];
        if (c.organiser == address(0) || !c.finalizationRequested) revert UnknownCollection();
        return c.successHandle;
    }

    function revealOutcome(
        uint256 collectionId,
        bool cleartext,
        bytes32[] calldata handlesList,
        bytes calldata abiEncodedCleartexts,
        bytes calldata decryptionProof
    ) external {
        Collection storage c = collections[collectionId];
        if (c.organiser == address(0)) revert UnknownCollection();
        if (c.outcome != Outcome.PENDING || !c.finalizationRequested) revert AlreadyFinalized();
        bytes32[] memory expectedHandles = new bytes32[](1);
        expectedHandles[0] = ebool.unwrap(c.successHandle);
        if (handlesList.length != 1 || handlesList[0] != expectedHandles[0]) revert NoRefund();
        if (keccak256(abiEncodedCleartexts) != keccak256(abi.encode(cleartext))) revert NoRefund();
        FHE.checkSignatures(expectedHandles, abiEncodedCleartexts, decryptionProof);
        c.outcome = cleartext ? Outcome.TARGET_MET : Outcome.TARGET_NOT_MET;
        emit Finalized(collectionId, c.outcome);
    }

    function withdraw(uint256 collectionId) external {
        Collection storage c = collections[collectionId];
        if (c.organiser == address(0)) revert UnknownCollection();
        if (msg.sender != c.organiser) revert NotOrganiser();
        if (c.outcome != Outcome.TARGET_MET) revert NoRefund();
        if (c.withdrawn) revert AlreadyClaimed();
        c.withdrawn = true;
        FHE.allowTransient(c.encryptedTotal, address(token));
        token.confidentialTransfer(c.organiser, c.encryptedTotal);
        emit Withdrawn(collectionId, c.organiser);
    }

    function claimRefund(uint256 collectionId) external {
        Collection storage c = collections[collectionId];
        if (c.organiser == address(0)) revert UnknownCollection();
        if (c.outcome != Outcome.TARGET_NOT_MET) revert NoRefund();
        if (!contributed[collectionId][msg.sender]) revert NotContributor();
        if (claimed[collectionId][msg.sender]) revert AlreadyClaimed();
        claimed[collectionId][msg.sender] = true;
        euint64 amount = contributionAmounts[collectionId][msg.sender];
        FHE.allowTransient(amount, address(token));
        token.confidentialTransfer(msg.sender, amount);
        emit Refunded(collectionId, msg.sender);
    }
}
