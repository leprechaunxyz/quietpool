# QuietPool — 3-minute demo script (draft)

**Recording status:** Draft only. Replace bracketed notes with actual test/deployment evidence before recording.

**0:00–0:20 — The problem**

Group collections usually expose who paid and how much they sent. That can make a simple shared goal unnecessarily public.

**0:20–0:45 — The idea**

QuietPool is a private group collection built for BNB Chain with Zama FHEVM. The organiser sets a target and deadline. Members contribute without publishing their individual amounts or the running total.

**0:45–1:20 — Create a pool**

Show the create screen. Explain that the target and deadline are public and become fixed when the pool is created. The Create button stays locked until the app verifies the required shared contract on the selected network.

**1:20–1:55 — Contribute privately**

Show a member contributing. Explain that the amount is encrypted before it is used by the contract. Do not show private amounts. Demonstrate only after the automated mock test and wallet test are complete.

**1:55–2:25 — Reveal the outcome**

After the deadline, the contract evaluates the encrypted total and the minimum of three positive contributing wallet addresses. The only public result is TARGET_MET or TARGET_NOT_MET.

**2:25–2:50 — Withdraw or refund**

If successful, the organiser can withdraw the encrypted aggregate. If unsuccessful, contributors can claim their own refunds. The organiser may learn the aggregate from their received balance.

**2:50–3:00 — Close**

QuietPool aims to make group funding more private without hiding whether the shared goal succeeded. Add verified CI status, testnet address, and repository link only after those checks pass.
