import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";

const DAY = 24 * 60 * 60;

async function fixture() {
  const connection = await network.create();
  const { viem, fhevm } = connection;
  const [organiser, alice, bob, carol, dave, erin] = await viem.getWalletClients();
  const underlying = await viem.deployContract("MockERC20");
  const token = await viem.deployContract("MockConfidentialToken", [underlying.address]);
  const pool: any = await viem.deployContract("QuietPool", [token.address]);

  async function create(target = 300n, deadlineOffset = DAY) {
    const deadline = Math.floor(Date.now() / 1000) + deadlineOffset;
    await pool.write.createCollection([target, BigInt(deadline)], { account: organiser.account });
    const id = await pool.read.collectionCount();
    return { id, deadline };
  }

  async function mintAndApprove(user: typeof alice, deadline: number) {
    const encrypted = await fhevm.helpers.encryptUint64({
      value: 1000n,
      contractAddress: token.address,
      userAddress: user.account.address
    });
    await token.write.mint([user.account.address, encrypted.externalEuint64, encrypted.inputProof], { account: user.account });
    await token.write.setOperator([pool.address, BigInt(deadline + DAY * 10), encrypted.externalEuint64, encrypted.inputProof], { account: user.account });
  }

  async function contribute(id: bigint, user: typeof alice, amount: bigint) {
    const encrypted = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: pool.address,
      userAddress: user.account.address
    });
    await pool.write.contribute([id, encrypted.externalEuint64, encrypted.inputProof], { account: user.account });
  }

  async function reveal(id: bigint, success: boolean) {
    const handle = await pool.read.getSuccessHandle([id]);
    const decrypted = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    assert.equal(decrypted.clearValue, success);
    const proof = decrypted.checkSignaturesArgs;
    await pool.write.revealOutcome([
      id, decrypted.clearValue, proof.handlesList, proof.abiEncodedCleartexts, proof.decryptionProof
    ], { account: organiser.account });
  }

  async function expire() {
    await connection.networkHelpers.time.increase(DAY + 2);
    await connection.networkHelpers.mine();
  }

  return { connection, viem, fhevm, organiser, alice, bob, carol, dave, erin, underlying, token, pool, create, mintAndApprove, contribute, reveal, expire };
}

void describe("QuietPool shared multi-collection contract — Zama FHEVM mock", async function () {
  void it("rejects a zero token address", async function () {
    const { viem } = await fixture();
    await assert.rejects(viem.deployContract("QuietPool", ["0x0000000000000000000000000000000000000000"]));
  });

  void it("rejects zero targets and expired collection deadlines", async function () {
    const f = await fixture();
    const now = Math.floor(Date.now() / 1000);
    await assert.rejects(f.pool.write.createCollection([0n, BigInt(now + DAY)], { account: f.organiser.account }));
    await assert.rejects(f.pool.write.createCollection([1n, BigInt(now - 1)], { account: f.organiser.account }));
    assert.equal(await f.pool.read.collectionCount(), 0n);
  });

  void it("creates multiple independently configured collections in one deployment", async function () {
    const f = await fixture();
    const a = await f.create(300n);
    const b = await f.create(900n);
    assert.equal(a.id, 1n);
    assert.equal(b.id, 2n);
    assert.equal(await f.pool.read.collectionCount(), 2n);
    const ca = await f.pool.read.getCollection([a.id]);
    const cb = await f.pool.read.getCollection([b.id]);
    assert.equal(ca[0].toLowerCase(), f.organiser.account.address.toLowerCase());
    assert.equal(ca[1], 300n);
    assert.equal(cb[1], 900n);
    assert.equal(ca[2], BigInt(a.deadline));
    assert.equal(cb[2], BigInt(b.deadline));
  });

  void it("isolates contributions and positive-contributor counts between collections", async function () {
    const f = await fixture();
    const a = await f.create(300n);
    const b = await f.create(100n);
    for (const user of [f.alice, f.bob, f.carol]) {
      await f.mintAndApprove(user, Math.max(a.deadline, b.deadline));
      await f.contribute(a.id, user, 100n);
    }
    const bConfig = await f.pool.read.getCollection([b.id]);
    assert.equal(bConfig[3], 0);
    assert.equal(await f.pool.read.contributed([b.id, f.alice.account.address]), false);
    assert.equal(await f.pool.read.contributed([a.id, f.alice.account.address]), true);
  });

  void it("exposes a contributor's own encrypted handle but not another wallet's handle", async function () {
    const f = await fixture();
    const a = await f.create();
    await f.mintAndApprove(f.alice, a.deadline);
    await f.contribute(a.id, f.alice, 125n);
    const own = await f.pool.read.getMyContributionHandle([a.id], { account: f.alice.account });
    assert.notEqual(own, "0x" + "00".repeat(32));
    await assert.rejects(f.pool.read.getMyContributionHandle([a.id], { account: f.bob.account }));
  });

  void it("rejects contributions at or after that collection's deadline", async function () {
    const f = await fixture();
    const a = await f.create();
    await f.mintAndApprove(f.alice, a.deadline);
    await f.expire();
    await assert.rejects(f.contribute(a.id, f.alice, 100n));
  });

  void it("rejects finalization before the collection deadline", async function () {
    const f = await fixture();
    const a = await f.create();
    await assert.rejects(f.pool.write.finalize([a.id]));
  });

  void it("rejects withdrawal before a successful reveal and refunds before a failed reveal", async function () {
    const f = await fixture();
    const a = await f.create();
    await assert.rejects(f.pool.write.withdraw([a.id], { account: f.organiser.account }));
    await assert.rejects(f.pool.write.claimRefund([a.id], { account: f.alice.account }));
  });

  void it("requires three positive wallet addresses even when the target is met", async function () {
    const f = await fixture();
    const a = await f.create(200n);
    for (const user of [f.alice, f.bob]) {
      await f.mintAndApprove(user, a.deadline);
      await f.contribute(a.id, user, 100n);
    }
    await f.expire();
    await f.pool.write.finalize([a.id]);
    await f.reveal(a.id, false);
    const config = await f.pool.read.getCollection([a.id]);
    assert.equal(config[3], 2);
  });

  void it("requires the target to be met even with three positive contributors", async function () {
    const f = await fixture();
    const a = await f.create(300n);
    for (const user of [f.alice, f.bob, f.carol]) {
      await f.mintAndApprove(user, a.deadline);
      await f.contribute(a.id, user, 50n);
    }
    await f.expire();
    await f.pool.write.finalize([a.id]);
    await f.reveal(a.id, false);
    assert.equal((await f.pool.read.getCollection([a.id]))[3], 2);
  });

  void it("finalizes a successful collection and allows only its organiser one withdrawal", async function () {
    const f = await fixture();
    const a = await f.create(300n);
    for (const user of [f.alice, f.bob, f.carol]) {
      await f.mintAndApprove(user, a.deadline);
      await f.contribute(a.id, user, 100n);
    }
    await f.expire();
    await f.pool.write.finalize([a.id]);
    await f.reveal(a.id, true);
    await f.pool.write.withdraw([a.id], { account: f.organiser.account });
    assert.equal((await f.pool.read.getCollection([a.id]))[5], true);
    await assert.rejects(f.pool.write.withdraw([a.id], { account: f.organiser.account }));
    await assert.rejects(f.pool.write.withdraw([a.id], { account: f.alice.account }));
  });

  void it("refunds each contributor once for a failed collection", async function () {
    const f = await fixture();
    const a = await f.create(500n);
    for (const user of [f.alice, f.bob]) {
      await f.mintAndApprove(user, a.deadline);
      await f.contribute(a.id, user, 100n);
    }
    await f.expire();
    await f.pool.write.finalize([a.id]);
    await f.reveal(a.id, false);
    await f.pool.write.claimRefund([a.id], { account: f.alice.account });
    await f.pool.write.claimRefund([a.id], { account: f.bob.account });
    assert.equal(await f.pool.read.claimed([a.id, f.alice.account.address]), true);
    await assert.rejects(f.pool.write.claimRefund([a.id], { account: f.alice.account }));
    await assert.rejects(f.pool.write.claimRefund([a.id], { account: f.dave.account }));
  });

  void it("keeps result, withdrawal and refund state independent across collections", async function () {
    const f = await fixture();
    const success = await f.create(300n);
    const failure = await f.create(500n);
    for (const user of [f.alice, f.bob, f.carol]) {
      await f.mintAndApprove(user, Math.max(success.deadline, failure.deadline));
      await f.contribute(success.id, user, 100n);
      await f.contribute(failure.id, user, 50n);
    }
    await f.expire();
    await f.pool.write.finalize([success.id]);
    await f.pool.write.finalize([failure.id]);
    await f.reveal(success.id, true);
    await f.reveal(failure.id, false);
    await f.pool.write.withdraw([success.id], { account: f.organiser.account });
    await f.pool.write.claimRefund([failure.id], { account: f.alice.account });
    const s = await f.pool.read.getCollection([success.id]);
    const fail = await f.pool.read.getCollection([failure.id]);
    assert.equal(s[3], 1);
    assert.equal(s[5], true);
    assert.equal(fail[3], 2);
    assert.equal(fail[5], false);
    assert.equal(await f.pool.read.claimed([failure.id, f.alice.account.address]), true);
    assert.equal(await f.pool.read.claimed([success.id, f.alice.account.address]), false);
  });

  void it("rejects a forged cleartext and a mismatched handle", async function () {
    const f = await fixture();
    const a = await f.create(300n);
    for (const user of [f.alice, f.bob, f.carol]) {
      await f.mintAndApprove(user, a.deadline);
      await f.contribute(a.id, user, 100n);
    }
    await f.expire();
    await f.pool.write.finalize([a.id]);
    const handle = await f.pool.read.getSuccessHandle([a.id]);
    const decrypted = await f.fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    const proof = decrypted.checkSignaturesArgs;
    await assert.rejects(f.pool.write.revealOutcome([
      a.id, false, proof.handlesList, proof.abiEncodedCleartexts, proof.decryptionProof
    ]));
    await assert.rejects(f.pool.write.revealOutcome([
      a.id, true, [("0x" + "00".repeat(32)) as `0x${string}`],
      proof.abiEncodedCleartexts, proof.decryptionProof
    ]));
    assert.equal((await f.pool.read.getCollection([a.id]))[3], 0);
  });
});
