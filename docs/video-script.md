# QuietPool — 3-minute demo script (status-accurate)

**On-screen disclosure:** “Contract tests use Zama FHEVM mocks. Not yet tested with real wallets or live BNB Testnet transactions.”

## 0:00–0:25 — The problem

Group collections can reveal more than a group needs to know. A contribution should not automatically become a public statement about someone's finances.

## 0:25–0:55 — The design

QuietPool explores private group collections on BNB Chain using Zama FHEVM. Instead of deploying a new contract for every collection, one shared contract stores many collections. Each one has its own organiser, target, deadline, contributions, result, withdrawal and refunds.

## 0:55–1:25 — Privacy and rules

Contribution amounts and the running total are intended to remain encrypted. The target and deadline are public. Contributions stop at the deadline. Success requires both reaching the target and at least three positive contributing wallet addresses. Wallet addresses are not proof of three different people.

## 1:25–1:55 — Contract test evidence

Show the contract and the GitHub Actions run. The shared-contract suite currently passes 13 automated tests using Zama's FHEVM mock environment. It covers multiple collection isolation, contribution restrictions, deadline checks, the two success conditions, public-decryption proof verification, organiser withdrawal and contributor refunds.

This is mock-FHE testing only. We have not tested real wallets, live BNB Testnet transactions or the production Zama relayer/KMS.

## 1:55–2:25 — One-time deployment and interface

Show the guided mobile interface. The setup flow derives a deterministic shared address from the compiled build artifact. Create remains locked until the on-chain runtime bytecode matches that build. The UI imports the contract ABI and bytecode from the compiler artifact rather than maintaining a separate handwritten ABI.

Do not imply that the complete collection journey is live: browser encryption, contribution, reveal and settlement actions still need the FHE relayer integration and browser end-to-end validation.

## 2:25–2:50 — What remains

The next milestone is the browser flow on a local FHEVM chain: deploy, create a collection, contribute from three wallets, reveal the result, and exercise withdrawal and refunds. After that, the same path needs BNB Testnet wallet validation.

## 2:50–3:00 — Close

QuietPool is an experiment in private group funding with independently managed collections and a deliberately limited public result. The contract has passed mock-FHE tests; real-wallet and live-network validation are still ahead.

**Repository:** https://github.com/leprechaunxyz/quietpool
**Verified mock contract run:** https://github.com/leprechaunxyz/quietpool/actions/runs/53123921307
