import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { ContractFactory, getBytes, getCreate2Address, hexlify, keccak256, toUtf8Bytes } from "ethers";
import { network } from "hardhat";

const connection = await network.create();
const { viem, fhevm } = connection;
const wallets = await viem.getWalletClients();
const [organiser, alice, bob, carol] = wallets;
const underlying = await viem.deployContract("MockERC20");
const token = await viem.deployContract("MockConfidentialToken", [underlying.address]);
const create2Proxy = await viem.deployContract("Create2Deployer");
const rpcProvider = connection.provider;

if (!rpcProvider?.request) {
  throw new Error("Hardhat local network connection does not expose an EIP-1193 provider for the browser bridge.");
}

const accounts = [organiser, alice, bob, carol].map(w => w.account.address);
for (const user of [alice, bob, carol]) {
  await underlying.write.mint([user.account.address, 1000_000000n], { account: organiser.account });
}

let lastCodeRpc = null;
const feeLog = [];
const api = createServer(async (req, res) => {
  res.setHeader("access-control-allow-origin", "http://127.0.0.1:4173");
  res.setHeader("access-control-allow-headers", "content-type");
  res.setHeader("access-control-allow-methods", "POST, OPTIONS");
  if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  const send = (status, data) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(data, (_key, value) => typeof value === "bigint" ? value.toString() : value));
  };
  try {
    if (req.url === "/__test/rpc") {
      const result = await rpcProvider.request({ method: body.method, params: body.params || [] });
      if (body.method === "eth_getCode") lastCodeRpc = { params: body.params, result };
      return send(200, { result });
    }
    if (req.url === "/__test/fee-log") { feeLog.push(body); return send(200, { ok: true }); }
    if (req.url === "/__test/debug") return send(200, { lastCodeRpc, feeLog });
    if (req.url === "/__test/fhe/encrypt") {
      const encrypted = await fhevm.helpers.encryptUint64({
        value: BigInt(body.value),
        contractAddress: body.contractAddress,
        userAddress: body.userAddress
      });
      return send(200, { externalEuint64: encrypted.externalEuint64, inputProof: encrypted.inputProof });
    }
    if (req.url === "/__test/fhe/public-decrypt") {
      const decrypted = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: body.handle });
      const proof = decrypted.checkSignaturesArgs;
      return send(200, {
        clearValue: decrypted.clearValue,
        abiEncodedCleartexts: proof.abiEncodedCleartexts ?? proof.abiEncodedClearValues,
        decryptionProof: proof.decryptionProof
      });
    }
    if (req.url === "/__test/time/increase") {
      await connection.networkHelpers.time.increase(Number(body.seconds));
      await connection.networkHelpers.mine();
      return send(200, { ok: true });
    }
    return send(404, { error: "Unknown local test endpoint." });
  } catch (error) {
    return send(500, { error: error?.shortMessage || error?.message || String(error) });
  }
});
await new Promise(resolve => api.listen(4174, "127.0.0.1", resolve));

const vite = spawn("npx", ["vite", "--mode", "e2e", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], {
  stdio: "inherit",
  env: {
    ...process.env,
    VITE_QUIETPOOL_TEST_TOKEN: token.address,
    VITE_QUIETPOOL_TEST_CREATE2_DEPLOYER: create2Proxy.address
  }
});

let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (vite.exitCode !== null) throw new Error("Vite e2e server exited before it became ready.");
    try {
      const response = await fetch("http://127.0.0.1:4173");
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(500);
  }
  if (!ready) throw new Error("Vite e2e server did not become ready.");

  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  await context.addInitScript(({ knownAccounts }) => {
    const listeners = new Map();
    const selected = () => {
      const index = Number(localStorage.getItem("quietpool-e2e-account") || "0");
      return knownAccounts[index] || knownAccounts[0];
    };
    const provider = {
      isMetaMask: true,
      request: async ({ method, params = [] }) => {
        if (method === "eth_requestAccounts" || method === "eth_accounts") return [selected()];
        if (method === "eth_chainId") return "0x7a69";
        if (method === "eth_sendTransaction") {
          const feeText = document.querySelector('[aria-label="Expected gas fee"]')?.textContent || "";
          await fetch("http://127.0.0.1:4174/__test/fee-log", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ feeText })
          });
        }
        if (method === "eth_sendTransaction" && localStorage.getItem("quietpool-e2e-reject-next") === "1") {
          localStorage.removeItem("quietpool-e2e-reject-next");
          const rejected = new Error("User rejected the transaction.");
          rejected.code = 4001;
          throw rejected;
        }
        if (method === "net_version") return "31337";
        const response = await fetch("http://127.0.0.1:4174/__test/rpc", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ method, params })
        });
        const result = await response.json();
        if (!response.ok || result.error) throw new Error(result.error || "Local RPC request failed.");
        return result.result;
      },
      on: (event, callback) => {
        const set = listeners.get(event) || new Set();
        set.add(callback);
        listeners.set(event, set);
      },
      removeListener: (event, callback) => listeners.get(event)?.delete(callback)
    };
    Object.defineProperty(window, "ethereum", { configurable: true, value: provider });
  }, { knownAccounts: accounts });

  const page = await context.newPage();
  const errors = [];
  const browserLogs = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => browserLogs.push(message.text()));
  await page.goto("http://127.0.0.1:4173");

  async function connectAs(index) {
    await page.evaluate(value => localStorage.setItem("quietpool-e2e-account", String(value)), index);
    await page.reload();
    await page.getByRole("button", { name: "Connect browser wallet" }).click();
    await page.getByText("BNB Testnet connected").waitFor({ timeout: 15000 });
  }

  async function openCollectionAs(index, id) {
    await connectAs(index);
    await page.getByRole("button", { name: "Open an existing collection" }).click();
    await page.getByLabel("Collection ID").fill(String(id));
    await page.getByRole("button", { name: "Open collection" }).click();
    await page.getByRole("heading", { name: "Collection details" }).waitFor();
  }

  async function contributeAs(index, id, amount = "100", failureCase = "") {
    await openCollectionAs(index, id);
    await page.getByLabel("Contribution amount (USDC)").fill(amount);
    if (failureCase === "wrap") await token.write.setWrapPaused([true], { account: organiser.account });
    if (failureCase === "approval") {
      await page.evaluate(() => localStorage.setItem("quietpool-e2e-reject-next", "1"));
    }
    await page.getByRole("button", { name: "Wrap amount into confidential USDC" }).click();
    if (failureCase === "wrap") {
      await page.getByText("USDC wrapping failed:", { exact: false }).waitFor({ timeout: 15000 });
      await token.write.setWrapPaused([false], { account: organiser.account });
      await page.getByRole("button", { name: "Wrap amount into confidential USDC" }).click();
    }
    if (failureCase === "approval") {
      await page.getByText("USDC approval failed:", { exact: false }).waitFor({ timeout: 15000 });
      await page.getByRole("button", { name: "Wrap amount into confidential USDC" }).click();
    }
    await page.getByText("USDC wrapped into confidential USDC.", { exact: false }).waitFor({ timeout: 20000 });
    await page.getByRole("button", { name: "Approve QuietPool" }).click();
    await page.getByText("QuietPool approved for confidential USDC.", { exact: false }).waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Encrypt & contribute" }).click();
    await page.getByText("Encrypted contribution confirmed on BNB Testnet.", { exact: false }).waitFor({ timeout: 20000 });
  }

  async function advanceOneDay() {
    const response = await fetch("http://127.0.0.1:4174/__test/time/increase", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ seconds: 86402 })
    });
    if (!response.ok) throw new Error("Could not advance local chain time.");
  }

  // One-time setup and a successful collection with three positive contributors.
  await page.getByRole("button", { name: "Connect browser wallet" }).click();
  await page.getByRole("button", { name: "Deploy shared QuietPool" }).click();
  let setupNotice = "";
  for (let attempt = 0; attempt < 40; attempt++) {
    setupNotice = await page.locator('[role="status"]').innerText();
    if (setupNotice.includes("verified") || setupNotice.includes("failed") || setupNotice.includes("match")) break;
    await delay(500);
  }
  if (!setupNotice.includes("verified")) {
    const artifact = JSON.parse(readFileSync("artifacts/contracts/QuietPool.sol/QuietPool.json", "utf8"));
    const refs = JSON.parse(readFileSync("generated/QuietPoolImmutableReferences.json", "utf8"));
    const factory = new ContractFactory(artifact.abi, artifact.bytecode);
    const deployTx = await factory.getDeployTransaction(token.address);
    const salt = keccak256(toUtf8Bytes("quietpool-bsc-testnet-shared-collection-v1"));
    const predicted = getCreate2Address(create2Proxy.address, salt, keccak256(deployTx.data));
    const actualCode = await rpcProvider.request({ method: "eth_getCode", params: [predicted, "latest"] });
    const lowerCaseCode = await rpcProvider.request({ method: "eth_getCode", params: [predicted.toLowerCase(), "latest"] });
    const actualBytes = getBytes(actualCode);
    const expectedBytes = getBytes(artifact.deployedBytecode);
    const mask = bytes => {
      const copy = Uint8Array.from(bytes);
      for (const positions of Object.values(refs)) {
        for (const position of positions) copy.fill(0, position.start, position.start + position.length);
      }
      return copy;
    };
    const actualNormal = mask(actualBytes);
    const expectedNormal = mask(expectedBytes);
    let mismatch = -1;
    for (let index = 0; index < Math.min(actualNormal.length, expectedNormal.length); index++) {
      if (actualNormal[index] !== expectedNormal[index]) { mismatch = index; break; }
    }
    const uiDebug = await page.evaluate(() => window.__QUIETPOOL_VERIFY_DEBUG || null);
    const rpcDebug = await (await fetch("http://127.0.0.1:4174/__test/debug")).json();
    const uiAddress = await page.locator(".address").innerText();
    throw new Error("Local UI setup failed: " + setupNotice +
      ` | uiAddress=${uiAddress} predicted=${predicted} lowerCaseBytes=${getBytes(lowerCaseCode).length} actualBytes=${actualBytes.length} expectedBytes=${expectedBytes.length} immutableEntries=${Object.keys(refs).length} mismatchAt=${mismatch} actual=${mismatch >= 0 ? hexlify(actualNormal.slice(mismatch, mismatch + 8)) : "none"} expected=${mismatch >= 0 ? hexlify(expectedNormal.slice(mismatch, mismatch + 8)) : "none"} uiDebug=${JSON.stringify(uiDebug)} rpcDebug=${JSON.stringify(rpcDebug)}` +
      (errors.length ? " | Browser errors: " + errors.join(" | ") : "") + (browserLogs.length ? " | Console: " + browserLogs.join(" | ") : ""));
  }
  await page.getByLabel("Target (USDC)").fill("300");
  await page.getByLabel("Deadline").selectOption("1");
  await page.getByRole("button", { name: "Create collection" }).click();
  await page.getByText("Collection created on BNB Testnet.", { exact: false }).waitFor({ timeout: 15000 });
  const successId = Number((await page.locator(".step-no").innerText()).match(/COLLECTION (\d+)/)?.[1]);
  if (!successId) throw new Error("The success collection ID was not shown in the UI.");

  await contributeAs(1, successId, "100", "wrap");
  await contributeAs(2, successId, "100", "approval");
  await contributeAs(3, successId);
  await advanceOneDay();
  await openCollectionAs(0, successId);
  await page.getByRole("button", { name: "Finalize & publicly reveal outcome" }).click();
  await page.getByText("Outcome publicly revealed and verified on-chain", { exact: false }).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Withdraw successful collection (organiser)" }).click();
  await page.getByText("Collection total withdrawn by the organiser.", { exact: false }).waitFor({ timeout: 15000 });

  // A second collection fails its target and returns the contributions.
  await page.getByRole("button", { name: "Back to create" }).click();
  await page.getByLabel("Target (USDC)").fill("500");
  await page.getByLabel("Deadline").selectOption("1");
  await page.getByRole("button", { name: "Create collection" }).click();
  await page.getByText("Collection created on BNB Testnet.", { exact: false }).waitFor({ timeout: 15000 });
  const failedId = Number((await page.locator(".step-no").innerText()).match(/COLLECTION (\d+)/)?.[1]);
  if (!failedId || failedId === successId) throw new Error("The failed collection ID was not created independently.");

  await contributeAs(1, failedId);
  await contributeAs(2, failedId);
  await advanceOneDay();
  await openCollectionAs(0, failedId);
  await page.getByRole("button", { name: "Finalize & publicly reveal outcome" }).click();
  await page.getByText("Outcome publicly revealed and verified on-chain", { exact: false }).waitFor({ timeout: 30000 });
  await openCollectionAs(1, failedId);
  await page.getByRole("button", { name: "Claim refund (failed collection)" }).click();
  await page.getByText("Your confidential contribution refund has been claimed.", { exact: false }).waitFor({ timeout: 15000 });
  await openCollectionAs(2, failedId);
  await page.getByRole("button", { name: "Claim refund (failed collection)" }).click();
  await page.getByText("Your confidential contribution refund has been claimed.", { exact: false }).waitFor({ timeout: 15000 });

  const feeDebug = await (await fetch("http://127.0.0.1:4174/__test/debug")).json();
  if (!feeDebug.feeLog.length || feeDebug.feeLog.some(entry => !entry.feeText.includes("Expected gas fee before"))) {
    throw new Error("At least one submitted transaction did not display its expected gas fee first: " + JSON.stringify(feeDebug.feeLog));
  }
  const requiredFeeLabels = [
    "Shared contract deployment", "Collection creation", "Underlying USDC approval",
    "Wrap into confidential USDC", "Confidential-token approval", "Encrypted contribution",
    "Collection finalization", "Public outcome reveal", "Collection settlement", "Contributor refund"
  ];
  for (const label of requiredFeeLabels) {
    if (!feeDebug.feeLog.some(entry => entry.feeText.includes(label))) {
      throw new Error("No pre-transaction gas estimate was shown for " + label + ".");
    }
  }
  if (errors.length) throw new Error("Browser errors: " + errors.join(" | "));
  console.log("PASS: Playwright completed setup, two collections, three successful encrypted contributions, public proof reveal, withdrawal, failed-collection refunds, explicit wrap/approval failure messages, and pre-transaction gas estimates for every transaction type.");
} finally {
  await browser?.close();
  vite.kill("SIGTERM");
  await new Promise(resolve => api.close(resolve));
  await connection.close();
}
