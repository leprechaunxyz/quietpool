// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

interface IMockUnderlyingERC20 {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

contract MockConfidentialToken is ZamaMultiChainConfig {
    address public immutable underlying;
    bool public wrapPaused;
    mapping(address => euint64) private balances;
    mapping(address => mapping(address => bool)) public operators;

    constructor(address underlyingAddress) {
        require(underlyingAddress != address(0), "zero underlying");
        underlying = underlyingAddress;
    }

    function setWrapPaused(bool paused) external {
        wrapPaused = paused;
    }

    function wrap(address to, uint256 amount) external returns (euint64 wrapped) {
        require(!wrapPaused, "mock wrap paused");
        require(IMockUnderlyingERC20(underlying).transferFrom(msg.sender, address(this), amount), "underlying transfer failed");
        require(amount <= type(uint64).max, "amount too large");
        wrapped = FHE.asEuint64(uint64(amount));
        balances[to] = FHE.add(balances[to], wrapped);
        FHE.allowThis(balances[to]);
        FHE.allow(balances[to], to);
    }

    function setOperator(address operator, uint48, externalEuint64, bytes calldata) external {
        operators[msg.sender][operator] = true;
    }

    function mint(address to, externalEuint64 amount, bytes calldata proof) external {
        euint64 value = FHE.fromExternal(amount, proof);
        balances[to] = FHE.add(balances[to], value);
        FHE.allowThis(balances[to]);
        FHE.allow(balances[to], to);
    }

    function confidentialBalanceOf(address account) external view returns (euint64) {
        return balances[account];
    }

    function confidentialTransferFrom(address from, address to, euint64 value)
        external returns (euint64 transferred)
    {
        require(msg.sender == from || operators[from][msg.sender], "not operator");
        require(FHE.isSenderAllowed(value), "handle not allowed");
        balances[from] = FHE.sub(balances[from], value);
        balances[to] = FHE.add(balances[to], value);
        FHE.allowThis(balances[from]);
        FHE.allowThis(balances[to]);
        FHE.allowTransient(value, msg.sender);
        FHE.allow(balances[from], from);
        FHE.allow(balances[to], to);
        return value;
    }

    function confidentialTransfer(address to, euint64 value)
        external returns (euint64 transferred)
    {
        require(FHE.isSenderAllowed(value), "handle not allowed");
        balances[msg.sender] = FHE.sub(balances[msg.sender], value);
        balances[to] = FHE.add(balances[to], value);
        FHE.allowThis(balances[msg.sender]);
        FHE.allowThis(balances[to]);
        FHE.allow(balances[to], to);
        return value;
    }
}