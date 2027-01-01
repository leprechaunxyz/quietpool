# QuietPool — X thread draft

**Draft only. Publish after CI and testnet claims are verified.**

1/ Group collections often make every contribution visible. QuietPool explores a more private alternative on BNB Chain using Zama FHEVM.

2/ The organiser sets a public target and deadline. Members contribute encrypted amounts; individual contributions and the running total are not intended to be public.

3/ The outcome is deliberately simple: after the deadline, the pool reveals only TARGET_MET or TARGET_NOT_MET.

4/ Success requires the target to be reached and at least three positive contributions from distinct wallet addresses. Addresses are not proof of distinct people.

5/ If successful, the organiser can withdraw the encrypted aggregate. If unsuccessful, contributors can claim their own refunds. The organiser may learn the aggregate through the received balance.

6/ QuietPool is being rebuilt with automated Zama FHEVM mock tests and a GitHub Actions pipeline. We will share test results and a testnet demo only after those checks actually pass.

Repository: https://github.com/leprechaunxyz/quietpool
