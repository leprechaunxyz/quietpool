import { chromium } from "@playwright/test";

const target = new URL(process.env.PUBLISHED_URL || "https://leprechaunxyz.github.io/quietpool/");
target.searchParams.set("sdk-smoke", "1");

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  const failed = [];
  const badResponses = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("requestfailed", request => failed.push({ url: request.url(), error: request.failure()?.errorText }));
  page.on("response", response => { if (response.status() >= 400) badResponses.push({ url: response.url(), status: response.status() }); });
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
  const response = await page.goto(target.toString(), { waitUntil: "networkidle", timeout: 60000 });
  if (!response?.ok()) throw new Error("Published URL returned HTTP " + response?.status());
  if (!(await page.getByRole("heading", { name: /Collect together/i }).isVisible())) throw new Error("QuietPool heading did not render on published URL.");
  await page.getByRole("button", { name: "Connect browser wallet" }).click();
  await page.waitForFunction(() => document.documentElement.dataset.quietpoolFheSdk === "ready", { timeout: 60000 });
  const encryption = await page.evaluate(async () => await window.__quietpoolFheSmoke());
  if (encryption.encryptedValueCount !== 1 || encryption.inputProofBytes < 1) throw new Error("Published page Zama encryption smoke failed.");
  const report = {
    result: "PASS",
    url: target.origin + target.pathname,
    status: response.status(),
    sdk: "initialized",
    encryption,
    pageErrors: errors.length,
    failedRequests: failed.length,
    badResponses: badResponses.length,
    walletTransactions: 0
  };
  if (errors.length || failed.length || badResponses.length) throw new Error(JSON.stringify({ ...report, errors, failed, badResponses }, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
