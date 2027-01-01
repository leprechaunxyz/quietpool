# QuietPool

QuietPool is an experimental private group-collection dApp for BNB Chain using Zama FHEVM. A single shared contract stores many independent collections. Each collection has its own organiser, public target, deadline, encrypted contributions and total, result, withdrawal and refunds.

> **Status (1 January 2027):** The shared multi-collection contract, Zama browser SDK integration and complete local-chain Playwright journey are implemented. CI passes 15 Zama FHEVM mock tests, TypeScript checks, the production frontend build, a wallet-free connection to the BSC Testnet Zama relayer, and the Playwright browser journey. The local browser journey uses a test-only FHE adapter; the production build explicitly checks that adapter is absent. This does **not** mean the app has been tested with real wallets or live BNB Testnet transactions. Do not use real funds.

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

The 15-contract-test suite covers:
- Multiple collections in one deployment with independent target/deadline settings.
- Contribution and state isolation between collections.
- Deadline enforcement and pre-finalization restrictions.
- The three-positive-wallet and target conditions.
- Successful withdrawal and failed-collection refunds.
- One-time claim guards and forged/mismatched public-decryption proofs.

The local-chain Playwright journey uses the actual browser UI and compiled contract artifacts. It deploys the shared contract, creates a successful collection, wraps and approves underlying mock USDC, records three encrypted contributions, reveals the result with a proof, and withdraws. It then creates a failed collection, reveals failure and claims two refunds. It also exercises explicit wrap and approval failure messages and verifies that every submitted UI transaction displayed an expected gas estimate first.

## Zama browser integration

- Production browser encryption and decryption use the official `@zama-fhe/sdk` package.
- Encrypted contributions use Zama input proofs.
- Contributors can request decryption of their own encrypted contribution using wallet-authorized decryption.
- Public outcome decryption submits Zama's proof to QuietPool for on-chain verification.
- The wallet-free CI probe uses the official SDK's BSC Testnet relayer transport to retrieve FHE public key and CRS material for chain ID 97. This confirms relayer connectivity only; it does not prove wallet authorization, transaction submission or live KMS decryption.

## Frontend deployment model

- The frontend imports QuietPool ABI, creation bytecode and deployed bytecode from the Hardhat build artifact. It does not define a handwritten QuietPool ABI.
- The one-time setup flow derives a deterministic shared address from the compiled creation bytecode, fixed salt and deterministic deployment proxy.
- Create is gated on comparing on-chain runtime bytecode with the compiled artifact, masking only compiler-declared immutable-reference slots.
- All visitors derive the same address from the same artifact and deployment salt; no browser-local address is used as the shared source of truth.
- The UI wraps underlying USDC into cUSDC using the ERC-7984 wrapper, obtains operator approval for QuietPool, and displays an estimated BNB gas fee before every submitted transaction.
- Wallet rejection, insufficient gas and token wrap/approval failures produce explicit user-facing messages.
- The local FHE adapter is aliased only in Vite's `e2e` mode. CI scans the production bundle for its unique marker and fails if the adapter is included.

## Remaining live-test limitations

- The deterministic deployment proxy, shared contract deployment, runtime-bytecode verification and complete wallet flow have not yet been exercised with a real wallet on BNB Testnet.
- Mobile layout is a single guided panel per step, but physical-device and wallet-modal testing remains outstanding.
- The wallet-free relayer test retrieves key material; it does not perform a wallet-signed encrypted contribution or a real public KMS decryption on BNB Testnet.

Do not describe QuietPool as real-wallet tested or audited. Do not use real funds.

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
npm run typecheck
npm run build:production
npx playwright install chromium
npm run test:e2e
```

The production build compiles the Solidity artifact and exports compiler immutable-reference metadata before bundling. The Playwright suite runs against a local Hardhat FHEVM network. Its test adapter is not used by the production Vite mode.

## Security notes

The contributor threshold is based on distinct wallet addresses, not verified people. FHE contract tests use a mock environment. Real relayer/KMS behaviour for user decryption, real token compatibility, wallet compatibility, deployment-proxy availability, real bytecode verification and mobile device behaviour still require live testnet testing. `contracts/mocks` is test-only and must never be deployed as a real asset.
