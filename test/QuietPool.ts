import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin-v3";

const DAY = 24 * 60 * 60;

async function fixture() {
  const connection = await network.create();
  const { viem, fhevm } = connection;
  const [organiser, alice, bob, carol, dave] = await viem.getWalletClients();
  const token = await viem.deployContract("MockConfidentialToken");
  const deadline = Math.floor(Date.now() / 1000) + DAY;
  const pool = await viem.deployContract("QuietPool", [token.address, 300n, BigInt(deadline)]);

  async function mintAndApprove(user: typeof alice, amount: bigint) {
    const encrypted = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: token.address,
      userAddress: user.account.address
    });
    await token.write.mint([user.account.address, encrypted.externalEuint64, encrypted.inputProof], {
      account: user.account
    });
    await token.write.setOperator([pool.address, BigInt(deadline + DAY), encrypted.externalEuint64, encrypted.inputProof], {
      account: user.account
    });
  }

  async function contribute(user: typeof alice, amount: bigint) {
    const encrypted = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: pool.address,
      userAddress: user.account.address
    });
    await pool.write.contribute([encrypted.externalEuint64, encrypted.inputProof], {
      account: user.account
    });
  }

  return { connection, viem, fhevm, organiser, alice, bob, carol, dave, token, pool, deadline, mintAndApprove, contribute };
}

void describe("QuietPool — Zama FHEVM mock", async function () {
  void it("rejects zero targets and expired deadlines", async function () {
    const { viem, token } = await fixture();
    const now = Math.floor(Date.now() / 1000);
    await assert.rejects(
      viem.deployContract("QuietPool", [token.address, 0n, BigInt(now + DAY)])
    );
    await assert.rejects(
      viem.deployContract("QuietPool", [token.address, 1n, BigInt(now - 1)])
    );
  });

  void it("accepts encrypted contributions from three separate wallets without exposing amounts", async function () {
    const f = await fixture();
    for (const user of [f.alice, f.bob, f.carol]) {
      await f.mintAndApprove(user, 100n);
      await f.contribute(user, 100n);
    }
    assert.equal(await f.pool.read.contributed([f.alice.account.address]), true);
    assert.equal(await f.pool.read.contributed([f.bob.account.address]), true);
    assert.equal(await f.pool.read.contributed([f.carol.account.address]), true);
    assert.equal(await f.pool.read.target(), 300n);
    assert.equal(await f.pool.read.outcome(), 0);
  });

  void it("prevents contributions at or after the deadline", async function () {
    const f = await fixture();
    await f.mintAndApprove(f.alice, 100n);
    await f.connection.networkHelpers.time.increase(DAY + 1);
    await f.connection.networkHelpers.mine();
    await assert.rejects(f.contribute(f.alice, 100n));
  });

  void it("rejects finalization before the deadline", async function () {
    const f = await fixture();
    await assert.rejects(f.pool.write.finalize());
  });

  void it("rejects withdrawal before a successful reveal", async function () {
    const f = await fixture();
    await assert.rejects(f.pool.write.withdraw({ account: f.organiser.account }));
  });

  void it("rejects refunds before a failed reveal and for non-contributors", async function () {
    const f = await fixture();
    await assert.rejects(f.pool.write.claimRefund({ account: f.dave.account }));
    await assert.rejects(f.pool.write.claimRefund({ account: f.alice.account }));
  });

  void it("keeps organiser-only withdrawal and one-claim guards", async function () {
    const f = await fixture();
    await assert.rejects(f.pool.write.withdraw({ account: f.alice.account }));
    assert.equal(await f.pool.read.claimed([f.organiser.account.address]), false);
  });

  void it("finalizes a successful collection through Zama public decryption and permits one organiser withdrawal", async function () {
    const f = await fixture();
    for (const user of [f.alice, f.bob, f.carol]) {
      await f.mintAndApprove(user, 100n);
      await f.contribute(user, 100n);
    }
    await f.connection.networkHelpers.time.increase(DAY + 1);
    await f.connection.networkHelpers.mine();
    await f.pool.write.finalize();
    const handle = await f.pool.read.getSuccessHandle();
    const decrypted = await f.fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    assert.equal(decrypted.clearValue, true);
    const proof = decrypted.checkSignaturesArgs;
    await f.pool.write.revealOutcome([
      decrypted.clearValue,
      proof.handlesList,
      proof.abiEncodedCleartexts,
      proof.decryptionProof
    ]);
    assert.equal(await f.pool.read.outcome(), 1);
    await f.pool.write.withdraw({ account: f.organiser.account });
    assert.equal(await f.pool.read.claimed([f.organiser.account.address]), true);
    await assert.rejects(f.pool.write.withdraw({ account: f.organiser.account }));
  });

  void it("finalizes a failed collection and allows each positive contributor one refund", async function () {
    const f = await fixture();
    for (const user of [f.alice, f.bob]) {
      await f.mintAndApprove(user, 100n);
      await f.contribute(user, 100n);
    }
    await f.connection.networkHelpers.time.increase(DAY + 1);
    await f.connection.networkHelpers.mine();
    await f.pool.write.finalize();
    const handle = await f.pool.read.getSuccessHandle();
    const decrypted = await f.fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    assert.equal(decrypted.clearValue, false);
    const proof = decrypted.checkSignaturesArgs;
    await f.pool.write.revealOutcome([
      decrypted.clearValue,
      proof.handlesList,
      proof.abiEncodedCleartexts,
      proof.decryptionProof
    ]);
    assert.equal(await f.pool.read.outcome(), 2);
    await f.pool.write.claimRefund({ account: f.alice.account });
    await f.pool.write.claimRefund({ account: f.bob.account });
    assert.equal(await f.pool.read.claimed([f.alice.account.address]), true);
    assert.equal(await f.pool.read.claimed([f.bob.account.address]), true);
    await assert.rejects(f.pool.write.claimRefund({ account: f.alice.account }));
  });


  void it("fails when the target is met but fewer than three positive contributors participate", async function () {
    const f = await fixture();
    for (const user of [f.alice, f.bob]) {
      await f.mintAndApprove(user, 100n);
      await f.contribute(user, 100n);
    }
    await f.connection.networkHelpers.time.increase(DAY + 1);
    await f.connection.networkHelpers.mine();
    await f.pool.write.finalize();
    const handle = await f.pool.read.getSuccessHandle();
    const decrypted = await f.fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    assert.equal(decrypted.clearValue, false);
    const proof = decrypted.checkSignaturesArgs;
    await f.pool.write.revealOutcome([
      decrypted.clearValue,
      proof.handlesList,
      proof.abiEncodedCleartexts,
      proof.decryptionProof
    ]);
    assert.equal(await f.pool.read.outcome(), 2);
  });

  void it("fails when three positive contributors participate but the target is not met", async function () {
    const f = await fixture();
    for (const user of [f.alice, f.bob, f.carol]) {
      await f.mintAndApprove(user, 50n);
      await f.contribute(user, 50n);
    }
    await f.connection.networkHelpers.time.increase(DAY + 1);
    await f.connection.networkHelpers.mine();
    await f.pool.write.finalize();
    const handle = await f.pool.read.getSuccessHandle();
    const decrypted = await f.fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    assert.equal(decrypted.clearValue, false);
    const proof = decrypted.checkSignaturesArgs;
    await f.pool.write.revealOutcome([
      decrypted.clearValue,
      proof.handlesList,
      proof.abiEncodedCleartexts,
      proof.decryptionProof
    ]);
    assert.equal(await f.pool.read.outcome(), 2);
  });

  void it("rejects a forged cleartext and a mismatched handle before finalization", async function () {
    const f = await fixture();
    for (const user of [f.alice, f.bob, f.carol]) {
      await f.mintAndApprove(user, 100n);
      await f.contribute(user, 100n);
    }
    await f.connection.networkHelpers.time.increase(DAY + 1);
    await f.connection.networkHelpers.mine();
    await f.pool.write.finalize();
    const handle = await f.pool.read.getSuccessHandle();
    const decrypted = await f.fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    const proof = decrypted.checkSignaturesArgs;
    await assert.rejects(f.pool.write.revealOutcome([
      false,
      proof.handlesList,
      proof.abiEncodedCleartexts,
      proof.decryptionProof
    ]));
    await assert.rejects(f.pool.write.revealOutcome([
      true,
      [("0x" + "00".repeat(32)) as `0x${string}`],
      proof.abiEncodedCleartexts,
      proof.decryptionProof
    ]));
    assert.equal(await f.pool.read.outcome(), 0);
  });
});
