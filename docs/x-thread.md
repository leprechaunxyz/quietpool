# QuietPool — X thread

**1/** Group collections can expose more than a group needs to know. QuietPool explores a more private way to collect toward a shared goal on BNB Chain.

**2/** The organiser sets a public target and deadline. Members' contribution amounts and the running total are designed to stay encrypted using Zama FHEVM.

**3/** After the deadline, the intended public result is deliberately simple: TARGET_MET or TARGET_NOT_MET.

**4/** Success requires reaching the target and receiving at least three positive contributions from distinct wallet addresses. Addresses do not prove distinct human identities.

**5/** If successful, the organiser can withdraw the encrypted aggregate. If unsuccessful, eligible contributors can claim refunds. The organiser may learn the aggregate through the balance they receive.

**6/** The contract suite currently passes 12 automated tests using Zama's FHEVM mock environment, and the frontend production build passes in GitHub Actions.

**7/** Important qualification: this is mock-FHE testing. QuietPool has **not yet been tested with real wallets, live BNB Testnet transactions, or the production Zama relayer/KMS**. Contract deployment verification and the real-wallet collection flow are still unfinished.

**8/** We are sharing the work and test evidence transparently rather than presenting mock results as live-network proof.

CI run: https://github.com/leprechaunxyz/quietpool/actions/runs/53117119262
Repository: https://github.com/leprechaunxyz/quietpool
