# QuietPool — 3-minute demo script

**Required on-screen disclosure:** “Automated tests use Zama FHEVM mocks. Not yet tested with real wallets or live BNB Testnet transactions.”

## 0:00–0:25 — The problem

Group collections can expose more than the group needs to know. Everyone may be able to see who contributed and how much. That level of visibility is not always necessary for a shared goal.

## 0:25–0:50 — The idea

QuietPool explores private group collections on BNB Chain using Zama FHEVM. The organiser sets a target and deadline. Members' contribution amounts and the running total are designed to stay encrypted.

## 0:50–1:20 — The rules

The target and deadline are public. Contributions stop at the deadline. To succeed, a pool must reach its target and receive positive contributions from at least three distinct wallet addresses. Wallet addresses are not proof of three different people.

## 1:20–1:55 — What the contract tests cover

Show the GitHub Actions run and the automated test output. The suite currently has 12 passing tests in Zama's FHEVM mock environment. It covers deadline restrictions, contribution eligibility, encrypted contribution flows in the mock, the public outcome proof path, success and failure conditions, organiser withdrawal, and contributor refunds.

Be explicit: this is mock-FHE contract testing. We have not yet validated the flow with real wallets, live BNB Testnet transactions, or the production Zama relayer/KMS.

## 1:55–2:25 — The intended outcome

After the deadline, the intended public reveal is only TARGET_MET or TARGET_NOT_MET. If successful, the organiser can withdraw the encrypted aggregate. If unsuccessful, eligible contributors can claim refunds. The organiser may learn the aggregate from the balance they receive.

## 2:25–2:50 — Current build status

Show the mobile-first interface and the passing frontend build. Clarify that the test-token setup action is separate from contract deployment: it mints, approves and wraps a fixed 1,000 test USDCMock. The current collection-creation handler is still a placeholder, so do not stage or imply a completed live collection.

## 2:50–3:00 — Close

QuietPool is an experiment in making group funding more private while keeping the final goal outcome clear. The mock test suite and frontend build pass; real-wallet and live-network validation are the next milestones.

**End card:** GitHub repository — https://github.com/leprechaunxyz/quietpool
**CI evidence:** https://github.com/leprechaunxyz/quietpool/actions/runs/53117119262
