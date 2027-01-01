import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const server = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], {
  stdio: "inherit",
  env: { ...process.env, VITE_BASE_PATH: "/quietpool/" }
});
let browser;
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try { const response = await fetch("http://127.0.0.1:4173/quietpool/"); ready = response.ok; if (ready) break; } catch {}
    await delay(500);
  }
  if (!ready) throw new Error("Vite preview did not become ready.");
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  const failed = [];
  const badResponses = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("requestfailed", request => failed.push({ url: request.url(), error: request.failure()?.errorText }));
  page.on("response", response => { if (response.status() >= 400) badResponses.push({ url: response.url(), status: response.status() }); });
  await page.goto("http://127.0.0.1:4173/quietpool/?sdk-smoke=1", { waitUntil: "networkidle" });
  if (!(await page.getByRole("heading", { name: /Collect together/i }).isVisible())) throw new Error("QuietPool UI did not render at /quietpool/.");
  const baseAssets = await page.locator("script[type=module]").first().getAttribute("src");
  if (!baseAssets?.startsWith("/quietpool/")) throw new Error(`JS asset base path is wrong: ${baseAssets}`);
  const isolation = await page.evaluate(() => ({ isolated: crossOriginIsolated, sharedArrayBuffer: typeof SharedArrayBuffer !== "undefined" }));
  await page.addInitScript(() => {
    const account = "0x0000000000000000000000000000000000000001";
    const listeners = new Map();
    window.ethereum = {
      isMetaMask: true,
      request: async ({ method }) => {
        if (method === "eth_chainId") return "0x61";
        if (method === "eth_requestAccounts" || method === "eth_accounts") return [account];
        if (method === "net_version") return "97";
        if (method === "eth_getCode") return "0x";
        if (method === "eth_blockNumber") return "0x1";
        if (method === "eth_gasPrice") return "0x3b9aca00";
        if (method === "eth_getBalance") return "0xde0b6b3a7640000";
        if (method === "eth_call") return "0x";
        throw new Error("Unexpected read-only smoke RPC method: " + method);
      },
      on: (event, callback) => { const list = listeners.get(event) || []; list.push(callback); listeners.set(event, list); },
      removeListener: () => {},
      emit: () => {}
    };
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Connect browser wallet" }).click();
  await page.waitForFunction(() => document.documentElement.dataset.quietpoolFheSdk === "ready", { timeout: 30000 });
  const encryption = await page.evaluate(async () => await window.__quietpoolFheSmoke());
  if (encryption.encryptedValueCount !== 1 || encryption.inputProofBytes < 1) throw new Error("Zama browser encryption did not return a ciphertext and input proof.");
  if (errors.length || failed.length || badResponses.length) {
    throw new Error(JSON.stringify({ errors, failed, badResponses }, null, 2));
  }
  console.log(JSON.stringify({ result: "PASS", path: "/quietpool/", assetBase: baseAssets, zamaSdk: "initialized", encryption, crossOriginIsolated: isolation.isolated, sharedArrayBuffer: isolation.sharedArrayBuffer, walletTransactions: 0, pageErrors: errors.length, failedRequests: failed.length, badResponses: badResponses.length }, null, 2));
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
