import { useMemo, useState } from "react";
import { BrowserProvider, Contract, parseUnits } from "ethers";
import EthereumProvider from "@walletconnect/ethereum-provider";

const CHAIN_ID = 97;
const RPC = "https://data-seed-prebsc-1-s1.bnbchain.org:8545";
const TOKEN = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const WRAPPER = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const SHARED_POOL = "0x6dA1550512745057171134F06B5D81DCF2c1586F";
const PROJECT_ID = "4c2bb4a1a3c984e84bd86d1ef0c155f8";
const TOKEN_ABI = [
  "function mint(address to,uint256 amount) external",
  "function approve(address spender,uint256 amount) external returns (bool)"
];
const WRAPPER_ABI = ["function wrap(uint256 amount) external"];
const POOL_ABI = [
  "function createPool(uint64 target,uint64 deadline) external returns (address)",
  "function contribute(bytes32 amount,bytes calldata proof) external",
  "function outcome() view returns (uint8)"
];

type Wallet = { provider: any; address: string; chainId: number };

export default function App() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Connect a wallet to get started.");
  const [target, setTarget] = useState("");
  const [days, setDays] = useState("7");
  const [poolId, setPoolId] = useState("");
  const [setupDone, setSetupDone] = useState(false);
  const [contractReady] = useState(false);

  const validTarget = useMemo(() => /^\d+(\.\d{1,6})?$/.test(target) && Number(target) > 0, [target]);
  const validDays = useMemo(() => /^\d+$/.test(days) && Number(days) >= 1 && Number(days) <= 30, [days]);
  const onTestnet = wallet?.chainId === CHAIN_ID;

  async function attach(provider: any) {
    const browser = new BrowserProvider(provider);
    const accounts = await browser.send("eth_requestAccounts", []);
    const network = await browser.getNetwork();
    const next = { provider, address: accounts[0], chainId: Number(network.chainId) };
    setWallet(next);
    setNotice(Number(network.chainId) === CHAIN_ID ? "Wallet connected to BNB Testnet." : "Switch to BNB Testnet to continue.");
  }

  async function connectInjected() {
    if (!window.ethereum) {
      setNotice("No browser wallet found. Use WalletConnect instead.");
      return;
    }
    await attach(window.ethereum);
  }

  async function connectWalletConnect() {
    setBusy(true);
    try {
      const wc = await EthereumProvider.init({
        projectId: PROJECT_ID,
        chains: [CHAIN_ID],
        optionalChains: [CHAIN_ID],
        rpcMap: { [CHAIN_ID]: RPC },
        showQrModal: true,
        methods: ["eth_sendTransaction", "eth_sign", "personal_sign", "eth_chainId", "eth_accounts"],
        events: ["chainChanged", "accountsChanged"]
      });
      await wc.connect();
      await attach(wc);
    } catch (error: any) {
      setNotice(error?.shortMessage || error?.message || "WalletConnect could not connect.");
    } finally {
      setBusy(false);
    }
  }

  async function getTestTokens() {
    if (!wallet || !onTestnet || busy) return;
    setBusy(true);
    setNotice("Requesting the fixed 1,000 USDCMock setup sequence…");
    try {
      const signer = await new BrowserProvider(wallet.provider).getSigner();
      const amount = parseUnits("1000", 6);
      const token = new Contract(TOKEN, TOKEN_ABI, signer);
      const wrapper = new Contract(WRAPPER, WRAPPER_ABI, signer);
      await (await token.mint(wallet.address, amount)).wait();
      await (await token.approve(WRAPPER, amount)).wait();
      await (await wrapper.wrap(amount)).wait();
      setSetupDone(true);
      setNotice("Test-token setup completed: minted, approved, and wrapped 1,000 USDCMock.");
    } catch (error: any) {
      setNotice(error?.shortMessage || error?.message || "Test-token setup failed.");
    } finally {
      setBusy(false);
    }
  }

  async function createPool() {
    if (!wallet || !onTestnet || !contractReady || !validTarget || !validDays || busy) return;
    setBusy(true);
    setNotice("Create is locked until the shared contract and its verified deployment are available.");
    setBusy(false);
  }

  async function loadPool() {
    if (!/^\d+$/.test(poolId) || Number(poolId) <= 0) return;
    setNotice("Pool lookup will be available after the verified shared contract is deployed.");
  }

  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-mark">q</span> quietpool</a>
      <button className="connect" onClick={connectInjected} disabled={busy}>{wallet ? wallet.address.slice(0, 6) + "…" + wallet.address.slice(-4) : "Connect wallet"}</button>
    </header>
    <section className="intro">
      <p className="eyebrow">PRIVATE GROUP COLLECTIONS</p>
      <h1>Collect together.<br/><em>Keep amounts private.</em></h1>
      <p className="lede">Set a shared goal. Let everyone contribute privately. Reveal only whether the goal was reached.</p>
      <div className="wallet-options">
        <button className="primary" onClick={connectInjected} disabled={busy}>Connect browser wallet</button>
        <button className="secondary" onClick={connectWalletConnect} disabled={busy}>Connect with WalletConnect</button>
      </div>
      <p className="status" role="status">{notice}</p>
      {wallet && <p className="network">{onTestnet ? "BNB Testnet connected" : "Wrong network — switch to BNB Testnet"}</p>}
    </section>

    <section className="steps">
      <article className="panel">
        <div className="step-no">01</div>
        <h2>One-time test-token setup</h2>
        <p>Prepare a fixed 1,000 test USDCMock balance. This does not deploy the QuietPool contract and never changes with your contribution.</p>
        <button className="primary full" onClick={getTestTokens} disabled={!wallet || !onTestnet || busy || setupDone}>
          {setupDone ? "Test tokens ready" : busy ? "Processing…" : "Get 1,000 test USDC"}
        </button>
        <small>Three wallet-approved transactions: mint 1,000 · approve 1,000 · wrap 1,000. Contract deployment is a separate, unfinished step.</small>
      </article>

      <article className="panel">
        <div className="step-no">02</div>
        <h2>Create a collection</h2>
        <p>The target and deadline are public. They cannot be changed after the first contribution.</p>
        <label>Target (USDC)
          <input inputMode="decimal" placeholder="e.g. 300" value={target} onChange={e => setTarget(e.target.value)} />
        </label>
        <label>Deadline
          <select value={days} onChange={e => setDays(e.target.value)}>
            <option value="1">1 day</option><option value="3">3 days</option><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option>
          </select>
        </label>
        <button className="primary full" onClick={createPool} disabled={!wallet || !onTestnet || !contractReady || !validTarget || !validDays || busy}>Create collection</button>
        <small>Locked: contract deployment, exact bytecode verification and the pool-creation transaction are not implemented yet. Any code at an address is not sufficient verification.</small>
      </article>

      <article className="panel">
        <div className="step-no">03</div>
        <h2>Open a collection</h2>
        <p>Enter a collection ID from an invite link.</p>
        <label>Collection ID
          <input inputMode="numeric" placeholder="Collection ID" value={poolId} onChange={e => setPoolId(e.target.value)} />
        </label>
        <button className="secondary full" onClick={loadPool} disabled={!/^\d+$/.test(poolId) || Number(poolId) <= 0}>Open collection</button>
      </article>
    </section>

    <section className="privacy">
      <div><span className="privacy-dot"/><strong>What stays private</strong><p>Individual contribution amounts and the running total.</p></div>
      <div><span className="privacy-dot"/><strong>What becomes public</strong><p>Only TARGET_MET or TARGET_NOT_MET, after the deadline.</p></div>
      <div><span className="privacy-dot"/><strong>How success works</strong><p>The target plus at least three positive contributing wallet addresses.</p></div>
    </section>
    <footer>QuietPool · BNB Testnet · Powered by Zama FHEVM</footer>
  </main>;
}

declare global { interface Window { ethereum?: any } }
