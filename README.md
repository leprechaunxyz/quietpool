# QuietPool

QuietPool is an experimental private group-collection dApp for BNB Chain using Zama FHEVM. A single shared contract stores many independent collections. Each collection has its own organiser, public target, deadline, encrypted contributions and total, result, withdrawal and refunds.

> **Status (1 January 2027):** The shared multi-collection Solidity contract compiles and its 13-test suite passes in the Zama FHEVM mock environment. The frontend build is being revalidated after the guided setup/deployment changes. This is **mock-FHE testing only**: QuietPool has **not yet been tested with real wallets, live BNB Testnet transactions, or the production Zama relayer/KMS**. The browser end-to-end journey is not yet implemented. Do not use real funds.

## Product rules

- One shared contract deployment holds many collections.
- Each collection has its own organiser, target, deadline, encrypted total, positive contributor count, outcome, withdrawal state and refund state.
- Individual contribution amounts and the running total remain encrypted in the contract flow.
- Contributions close at that collection's deadline.
- After the deadline, the public reveal is only `TARGET_MET` or `TARGET_NOT_MET`.
- Success requires reaching the target and at least three positive contributions from distinct wallet addresses. Wallet addresses do not prove distinct human identities.
- On success, that collection's organiser can withdraw its encrypted aggregate.
- If the target is missed or fewer than three positive contributing addresses participate, contributors to that collection can claim refunds.
- Collections are isolated: contributions, outcomes, withdrawals and refunds are keyed by collection ID.

## Contract and tests

The shared contract is `contracts/QuietPool.sol`. It exposes collection creation, per-collection contribution, finalization, public-decryption proof verification, organiser withdrawal and contributor refunds.

The updated suite covers:
- Multiple collections in one deployment with independent target/deadline settings.
- Contribution and state isolation between collections.
- Deadline enforcement and pre-finalization restrictions.
- The three-positive-wallet and target conditions.
- Successful withdrawal and failed-collection refunds.
- One-time claim guards and forged/mismatched public-decryption proofs.

The latest verified run is [#53124358772](https://github.com/leprechaunxyz/quietpool/actions/runs/53124358772), on commit `6b0e7888e23f225772abcb765240de08aeb410aa`. It passed contract compilation, all 13 Zama FHEVM mock tests, TypeScript typechecking and the Vite production build. It does **not** include the requested browser end-to-end flow.

## Frontend deployment model

- The frontend imports the QuietPool ABI, creation bytecode and deployed bytecode from the Hardhat build artifact. It does not define a handwritten QuietPool ABI.
- The one-time setup flow derives a deterministic shared address from the compiled creation bytecode, fixed salt and deterministic deployment proxy.
- Create is gated on comparing on-chain runtime bytecode with the compiled artifact, while masking only compiler-declared immutable-reference slots.
- All visitors derive the same address from the same artifact and deployment salt; no browser-local address is used as the shared source of truth.
- The deployment proxy's availability and the deterministic deployment path on BNB Testnet still require a live wallet test.

## Remaining release blockers

- The browser FHE relayer integration for encrypted contribution inputs and public decryption is not yet wired into the UI.
- The collection detail screen currently reads public collection metadata; contribution, reveal, withdraw and refund actions are not yet connected in the browser.
- The requested Playwright browser test on a local FHEVM chain (setup, create, three contributions, reveal, withdraw and refund) is not yet in CI.
- The one-time deployment and runtime-bytecode verification path has not yet been exercised by a real wallet on BNB Testnet.
- Mobile layout is now a single guided panel per step, but physical-device and wallet-modal testing remains outstanding.

Do not merge or deploy until the browser flow is implemented and the full CI suite is green. Do not describe the project as real-wallet tested.

## BNB Testnet references

- Chain ID: 97
- USDCMock: `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`
- cUSDCMock: `0xbD875FBC6048461f703691793049Da082CeF9e78`
- Deterministic deployment proxy: `0x4e59b44847b379578588920cA78FbF26c0B4956C`

These are testnet references. Never use test tokens as real assets.

## Development

Requirements: Node.js 22.23.4+ and npm 10+.

```bash
npm ci
npm run compile
npm test
npm run build
```

The build compiles the Solidity artifact before bundling the frontend. GitHub Actions currently verifies dependency installation, compilation, mock tests and the Vite production build. The browser end-to-end job remains to be added.

## Security notes

The contributor threshold is based on distinct wallet addresses, not verified people. FHE properties are validated with a mock environment only. Production Zama relayer/KMS behaviour, real token compatibility, wallet compatibility, deployment-proxy availability, real bytecode verification, mobile device behaviour and the complete user journey must be tested before any production claim. `contracts/mocks` is test-only and must never be deployed as a real asset.
