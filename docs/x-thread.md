# QuietPool — X thread (status-accurate)

**1/** Group collections can expose more than a group needs to know. QuietPool explores private group funding on BNB Chain with Zama FHEVM.

**2/** One shared contract holds many collections. Each collection has its own organiser, target, deadline, contributions, result, withdrawal and refunds.

**3/** Individual contribution amounts and the running total are designed to stay encrypted. The target and deadline remain public.

**4/** After the deadline, the public reveal is limited to TARGET_MET or TARGET_NOT_MET.

**5/** Success requires reaching the target and at least three positive contributions from distinct wallet addresses. Addresses do not prove distinct human identities.

**6/** The updated shared-contract suite passes 13 automated tests in Zama's FHEVM mock environment, including collection isolation, settlement conditions, proof verification, withdrawal and refunds.

**7/** The frontend now derives its shared deployment address from the compiled build artifact and only unlocks Create after runtime bytecode verification. The mobile flow is being reshaped into one guided step per screen.

**8/** Important qualification: these are mock-FHE contract tests. QuietPool has **not yet been tested with real wallets, live BNB Testnet transactions or the production Zama relayer/KMS**. The browser FHE contribution/reveal/settlement flow and its local-chain browser test are still unfinished.

**9/** We are keeping the status explicit: mock test evidence is not live-network proof.

Mock contract CI: https://github.com/leprechaunxyz/quietpool/actions/runs/53124358772
Repository: https://github.com/leprechaunxyz/quietpool
