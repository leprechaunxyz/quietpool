# QuietPool

Private group collections on BNB Chain using Zama FHEVM.

> **Status:** Rebuild in progress. This repository is not production-ready. Test and deployment claims will be updated only after GitHub Actions passes.

## Product rules

- The organiser sets a public target and deadline when creating a pool.
- Members contribute confidential test tokens. Individual amounts and the aggregate stay encrypted.
- No contributions are accepted at or after the deadline.
- The only public reveal is `TARGET_MET` or `TARGET_NOT_MET`, after the deadline.
- Success requires both the target and at least three positive contributions from distinct wallet addresses. Wallet addresses do not prove distinct human identities.
- On success, only the organiser can withdraw the encrypted aggregate. The organiser may learn the aggregate through their received balance.
- If the target is missed or fewer than three positive contributing addresses participate, contributors can claim their own refunds.
- No withdrawal or refund is available before finalization; claims cannot be repeated.
- Target and deadline are immutable after deployment.

## One-time test-token setup

The in-app **Get test tokens** action is intended to perform one fixed sequence: mint exactly 1,000 USDCMock (6 decimals), approve exactly 1,000 USDCMock to the cUSDCMock wrapper, then wrap exactly 1,000 USDCMock. It must never derive the wrap amount from a contribution field.

## Development

Requirements: Node.js 22.23.4+ and npm 10+.

```bash
npm install
npm run compile
npm test
npm run build
```

The contract test suite uses Zama's Hardhat FHEVM mock plugin. The `QuietPool CI` workflow runs dependency installation, compilation, mock tests, and the Vite production build on every push and pull request.

## BNB Testnet references

- Chain ID: 97
- USDCMock: `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`
- cUSDCMock: `0xbD875FBC6048461f703691793049Da082CeF9e78`

These are testnet-only references. Never use test tokens as real funds.

## Security and limitations

The contributor threshold is based on distinct wallet addresses, not verified people. The contract's amounts and total are intended to remain encrypted, but contract correctness, ERC-7984 integration, relayer decryption, wallet compatibility, and deployed behavior must be validated before any production claim. The mock token under `contracts/mocks` is test-only and must never be deployed as a real asset.
