// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

/// @dev Local-chain-only deterministic deployment proxy used by the Playwright
///      journey. It is never imported by the frontend or production deployment.
contract Create2Deployer {
    fallback() external payable {
        assembly {
            let salt := calldataload(0)
            let size := sub(calldatasize(), 32)
            calldatacopy(0, 32, size)
            let deployed := create2(callvalue(), 0, size, salt)
            if iszero(deployed) { revert(0, 0) }
        }
    }
}
