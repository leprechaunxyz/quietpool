# QuietPool — X thread (status-accurate)

**1/** Group collections can expose more than a group needs to know. QuietPool explores private group funding on BNB Chain with Zama FHEVM.

**2/** One shared contract holds many collections. Each collection has its own organiser, target, deadline, contributions, result, withdrawal and refunds.

**3/** Individual contribution amounts and the running total remain encrypted. The target and deadline are public.

**4/** After the deadline, the public reveal is limited to TARGET_MET or TARGET_NOT_MET.

**5/** Success requires reaching the target and at least three positive contributions from distinct wallet addresses. Addresses do not prove distinct human identities.

**6/** The production browser flow uses Zama's official SDK for encrypted inputs, contributor-authorized decryption and public decryption proofs. The UI wraps USDC into cUSDC, approves QuietPool, and shows an estimated gas fee before each transaction.

**7/** CI passes 15 Zama FHEVM mock contract tests, TypeScript checks, the production build, and a wallet-free BSC Testnet relayer key retrieval check.

**8/** Playwright drives the actual UI on a local FHEVM chain through setup, create, three encrypted contributions, public proof reveal, withdrawal, and a failed collection with refunds. It also tests wrap/approval failure messages and pre-transaction gas estimates.

**9/** The local journey uses a test-only FHE adapter, and CI checks that it is absent from the production bundle. The relayer probe retrieves key material without a wallet; it is not live wallet/KMS validation. Real BNB Testnet transactions and physical mobile QA remain outstanding.

Latest green CI: https://github.com/leprechaunxyz/quietpool/actions/runs/53132657486
Repository: https://github.com/leprechaunxyz/quietpool
