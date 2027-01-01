# QuietPool — 3-minute demo script (status-accurate)

**On-screen disclosure:** “The local browser journey uses Zama FHEVM mocks and a test-only adapter. Real wallet transactions on BNB Testnet have not yet been validated.”

## 0:00–0:25 — The problem

Group collections can reveal more than a group needs to know. A contribution should not automatically become a public statement about someone's finances.

## 0:25–0:55 — The design

QuietPool explores private group collections on BNB Chain using Zama FHEVM. One shared contract stores many collections. Each one has its own organiser, target, deadline, encrypted contributions, result, withdrawal and refunds.

## 0:55–1:25 — Privacy and rules

Contribution amounts and the running total remain encrypted. The target and deadline are public. Contributions stop at the deadline. Success requires reaching the target and at least three positive contributing wallet addresses. Wallet addresses are not proof of three different people.

## 1:25–1:55 — Browser FHE and token flow

The production browser integration uses the official Zama SDK to encrypt contribution inputs and create proofs. Contributors can request decryption of their own encrypted amount. After the deadline, public outcome decryption submits a proof that QuietPool verifies on-chain.

The UI wraps underlying USDC into confidential USDC, obtains QuietPool operator approval, and shows an estimated BNB gas fee before each transaction.

## 1:55–2:25 — Automated evidence

Show the GitHub Actions run. CI passes 15 Zama FHEVM mock contract tests, typechecking, the production build, and a wallet-free request to the official BSC Testnet relayer for FHE public key and CRS material.

Then show the Playwright journey on a local FHEVM chain. It clicks through one-time setup, collection creation, three encrypted contributions, public proof reveal, withdrawal, and a failed collection with refunds. It also checks wrap and approval failure messages and confirms gas estimates are displayed before submitted transactions.

**Important:** The browser journey uses a test-only FHE adapter backed by the local FHEVM mock. CI verifies that adapter is absent from the production bundle. The wallet-free relayer check confirms key retrieval only; it does not prove live wallet authorization or KMS decryption.

## 2:25–2:50 — What remains

The next validation is a real wallet on BNB Testnet: deterministic deployment, runtime-bytecode verification, USDC wrapping, operator approval, encrypted contribution, private decryption, public proof reveal, withdrawal and refunds. Physical mobile-device and wallet-modal QA also remain.

## 2:50–3:00 — Close

QuietPool is an experiment in private group funding with independently managed collections and a deliberately limited public result. The local browser journey is automated; live wallet and testnet validation are still ahead.

**Repository:** https://github.com/leprechaunxyz/quietpool
**Latest green CI:** https://github.com/leprechaunxyz/quietpool/actions/runs/53132657486
