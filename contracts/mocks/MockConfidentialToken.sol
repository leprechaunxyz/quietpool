// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract MockConfidentialToken is ZamaMultiChainConfig {
    mapping(address => euint64) private balances;
    mapping(address => mapping(address => bool)) public operators;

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

    function confidentialTransferFrom(address from, address to, externalEuint64 amount, bytes calldata proof)
        external returns (euint64 transferred)
    {
        require(msg.sender == from || operators[from][msg.sender], "not operator");
        euint64 value = FHE.fromExternal(amount, proof);
        balances[from] = FHE.sub(balances[from], value);
        balances[to] = FHE.add(balances[to], value);
        FHE.allowThis(balances[from]);
        FHE.allowThis(balances[to]);
        FHE.allow(balances[from], from);
        FHE.allow(balances[to], to);
        return value;
    }

    function confidentialTransfer(address to, externalEuint64 amount, bytes calldata proof)
        external returns (euint64 transferred)
    {
        euint64 value;
        if (proof.length == 0) {
            value = euint64.wrap(externalEuint64.unwrap(amount));
        } else {
            value = FHE.fromExternal(amount, proof);
        }
        balances[msg.sender] = FHE.sub(balances[msg.sender], value);
        balances[to] = FHE.add(balances[to], value);
        FHE.allowThis(balances[msg.sender]);
        FHE.allowThis(balances[to]);
        FHE.allow(balances[to], to);
        return value;
    }
}