# QuietPool

QuietPool is an experimental private group-collection dApp concept for BNB Chain using Zama FHEVM. An organiser sets a public target and deadline; members contribute encrypted amounts. After the deadline, the intended public result is only whether the target was met.

> **Current status (1 January 2027):** The contract suite and frontend production build pass in GitHub Actions using Zama's FHEVM mock environment. This is **mock-FHE testing only**. The app has **not yet been tested with real wallets, real BNB Testnet transactions, or the production Zama relayer/KMS**. Do not treat this as production-ready or use real funds.

## Product rules

- The organiser sets a public target and deadline.
- Individual contribution amounts and the running total are intended to remain encrypted.
- Contributions close at the deadline.
- After the deadline, the intended public reveal is `TARGET_MET` or `TARGET_NOT_MET`.
- Success requires both the target and at least three positive contributions from distinct wallet addresses. Wallet addresses do not prove distinct human identities.
- On success, only the organiser can withdraw the encrypted aggregate. The organiser may learn the aggregate through their received balance.
- If the target is missed or fewer than three positive contributing addresses participate, contributors can claim their own refunds.
- Withdrawals and refunds are unavailable before finalization; claims cannot be repeated.
- Target and deadline are immutable after deployment.

## Test status

The latest verified GitHub Actions run is [#53117119262](https://github.com/leprechaunxyz/quietpool/actions/runs/53117119262), on commit `9a516182e3a454d368c8029997a9f14ea4e3dcda`.

It passed:
- Solidity contract compilation.
- 12 automated tests in the Zama FHEVM mock environment.
- Vite frontend production build.

These tests exercise mocked FHE flows and contract rules. They do **not** establish that the app works with real wallets, live BNB Testnet transactions, the Zama relayer/KMS, or physical mobile devices.

## Important implementation limitations

- The current **Get 1,000 test USDC** button performs a fixed test-token sequence: mint 1,000 USDCMock, approve 1,000 USDCMock to cUSDCMock, then wrap 1,000 USDCMock. It does not deploy the QuietPool contract.
- The current **Create collection** UI handler is a placeholder and does not submit a contract transaction.
- The current contract is a single-pool contract, not a factory; it does not expose the `createPool` method currently referenced by the frontend.
- The current frontend readiness check only checks for non-empty bytecode at a configured address. It does not verify that the deployed bytecode matches the tested contract.
- Therefore, contract deployment, bytecode verification, pool creation, contribution encryption and the complete real-wallet journey remain unfinished. Do not treat the deployed website as a functioning collection app until these are implemented and tested.

## One-time test-token setup

When used on BNB Testnet, the intended fixed sequence is:
1. Mint exactly 1,000 USDCMock (6 decimals).
2. Approve exactly 1,000 USDCMock to the cUSDCMock wrapper.
3. Wrap exactly 1,000 USDCMock.

The amount must never be derived from a contribution input. Each transaction requires the connected wallet to approve it.

## Development

Requirements: Node.js 22.23.4+ and npm 10+.

```bash
npm ci
npm run compile
npm test
npm run build
```

The `QuietPool CI` workflow runs dependency installation, compilation, mock tests, and the Vite production build on pushes and pull requests.

## BNB Testnet references

- Chain ID: 97
- USDCMock: `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`
- cUSDCMock: `0xbD875FBC6048461f703691793049Da082CeF9e78`

These are testnet-only references. Never use test tokens as real assets.

## Security and limitations

The contributor threshold is based on distinct wallet addresses, not verified people. The contract's privacy properties are tested with a mock FHE environment only. Real Zama relayer/KMS verification, token compatibility, wallet compatibility, deployed bytecode verification, end-to-end mobile behaviour, and the full user journey must be validated before any production claim. The mock token under `contracts/mocks` is test-only and must never be deployed as a real asset.
