import { useEffect, useMemo, useState } from "react";
import {
  BrowserProvider, Contract, ContractFactory, concat, getBytes, getCreate2Address,
  hexlify, keccak256, parseUnits, toUtf8Bytes
} from "ethers";
import EthereumProvider from "@walletconnect/ethereum-provider";
import QuietPoolArtifact from "../../artifacts/contracts/QuietPool.sol/QuietPool.json";

const CHAIN_ID = 97;
const RPC = "https://data-seed-prebsc-1-s1.bnbchain.org:8545";
const TOKEN = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const CREATE2_DEPLOYER = "0x4e59b44847b379578588920cA78FbF26c0B4956C";
const DEPLOYMENT_SALT = keccak256(toUtf8Bytes("quietpool-bsc-testnet-shared-collection-v1"));
const PROJECT_ID = "4c2bb4a1a3c984e84bd86d1ef0c155f8";

type Wallet = { provider: any; address: string; chainId: number };
type Artifact = {
  abi: any[];
  bytecode: string;
  deployedBytecode: string;
  immutableReferences?: Record<string, Array<{ start: number; length: number }>>;
};
const artifact = QuietPoolArtifact as Artifact;

function normalizeRuntime(code: string, refs: Artifact["immutableReferences"] = {}) {
  const bytes = getBytes(code);
  for (const locations of Object.values(refs || {})) {
    for (const { start, length } of locations) bytes.fill(0, start, start + length);
  }
  return hexlify(bytes).toLowerCase();
}

async function deploymentPlan() {
  const factory = new ContractFactory(artifact.abi, artifact.bytecode);
  const tx = await factory.getDeployTransaction(TOKEN);
  if (!tx.data) throw new Error("Compiled QuietPool creation bytecode is missing.");
  const initCode = tx.data;
  const address = getCreate2Address(CREATE2_DEPLOYER, DEPLOYMENT_SALT, keccak256(initCode));
  return { initCode, address };
}

async function verifyDeployment(provider: BrowserProvider, address: string) {
  const code = await provider.getCode(address);
  if (code === "0x") return false;
  return normalizeRuntime(code, artifact.immutableReferences) ===
    normalizeRuntime(artifact.deployedBytecode, artifact.immutableReferences);
}

export default function App() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Connect a wallet to begin.");
  const [screen, setScreen] = useState<"connect" | "setup" | "create" | "collection">("connect");
  const [contractReady, setContractReady] = useState(false);
  const [sharedAddress, setSharedAddress] = useState("");
  const [target, setTarget] = useState("");
  const [days, setDays] = useState("7");
  const [collectionId, setCollectionId] = useState("");
  const [collectionInfo, setCollectionInfo] = useState<any>(null);

  const validTarget = useMemo(() => /^\d+(\.\d{1,6})?$/.test(target) && Number(target) > 0, [target]);
  const onTestnet = wallet?.chainId === CHAIN_ID;

  async function refreshDeployment(provider: BrowserProvider) {
    const plan = await deploymentPlan();
    setSharedAddress(plan.address);
    const ready = await verifyDeployment(provider, plan.address);
    setContractReady(ready);
    return ready;
  }

  async function attach(provider: any) {
    const browser = new BrowserProvider(provider);
    const accounts = await browser.send("eth_requestAccounts", []);
    const network = await browser.getNetwork();
    const next = { provider, address: accounts[0], chainId: Number(network.chainId) };
    setWallet(next);
    if (Number(network.chainId) === CHAIN_ID) {
      const ready = await refreshDeployment(browser);
      setScreen(ready ? "create" : "setup");
      setNotice(ready ? "The shared contract matches this compiled build." : "The shared contract has not yet been deployed and verified.");
    } else {
      setScreen("connect");
      setNotice("Switch to BNB Testnet (chain ID 97) to continue.");
    }
  }

  async function connectInjected() {
    if (!window.ethereum) {
      setNotice("No injected wallet found. Use WalletConnect.");
      return;
    }
    setBusy(true);
    try { await attach(window.ethereum); }
    catch (error: any) { setNotice(error?.shortMessage || error?.message || "Wallet connection failed."); }
    finally { setBusy(false); }
  }

  async function connectWalletConnect() {
    setBusy(true);
    try {
      const wc = await EthereumProvider.init({
        projectId: PROJECT_ID, chains: [CHAIN_ID], optionalChains: [CHAIN_ID],
        rpcMap: { [CHAIN_ID]: RPC }, showQrModal: true,
        methods: ["eth_sendTransaction", "eth_sign", "personal_sign", "eth_chainId", "eth_accounts"],
        events: ["chainChanged", "accountsChanged"]
      });
      await wc.connect();
      await attach(wc);
    } catch (error: any) {
      setNotice(error?.shortMessage || error?.message || "WalletConnect could not connect.");
    } finally { setBusy(false); }
  }

  async function deploySharedContract() {
    if (!wallet || !onTestnet || busy) return;
    setBusy(true);
    setNotice("Checking the deterministic deployer and preparing the compiled QuietPool bytecode…");
    try {
      const browser = new BrowserProvider(wallet.provider);
      const signer = await browser.getSigner();
      const plan = await deploymentPlan();
      const deployerCode = await browser.getCode(CREATE2_DEPLOYER);
      if (deployerCode === "0x") throw new Error("The deterministic deployment proxy is not available on this network.");
      const existing = await browser.getCode(plan.address);
      if (existing === "0x") {
        const tx = await signer.sendTransaction({ to: CREATE2_DEPLOYER, data: concat([DEPLOYMENT_SALT, plan.initCode]) });
        setNotice("Deployment transaction submitted. Waiting for confirmation…");
        await tx.wait();
      }
      const verified = await verifyDeployment(browser, plan.address);
      if (!verified) throw new Error("On-chain runtime bytecode does not match the compiled QuietPool build. Create remains locked.");
      setSharedAddress(plan.address);
      setContractReady(true);
      setScreen("create");
      setNotice("Shared QuietPool deployment verified against this compiled build. All visitors derive the same shared address.");
    } catch (error: any) {
      setNotice(error?.shortMessage || error?.message || "Shared contract deployment failed.");
    } finally { setBusy(false); }
  }

  async function createCollection() {
    if (!wallet || !onTestnet || !contractReady || !validTarget || busy) return;
    setBusy(true);
    try {
      const browser = new BrowserProvider(wallet.provider);
      const signer = await browser.getSigner();
      const contract = new Contract(sharedAddress, artifact.abi, signer);
      const createFragment = artifact.abi.find((item: any) => item.type === "function" && item.name === "createCollection");
      if (!createFragment) throw new Error("createCollection is missing from the compiled contract ABI.");
      const targetUnits = parseUnits(target, 6);
      if (targetUnits > (1n << 64n) - 1n) throw new Error("Target is too large.");
      const deadline = BigInt(Math.floor(Date.now() / 1000) + Number(days) * 86400);
      const tx = await contract.getFunction(createFragment.name)(targetUnits, deadline);
      setNotice("Collection transaction submitted. Waiting for confirmation…");
      const receipt = await tx.wait();
      const eventFragment = artifact.abi.find((item: any) => item.type === "event" && item.name === "CollectionCreated");
      if (!eventFragment) throw new Error("CollectionCreated event is missing from the compiled ABI.");
      const iface = contract.interface;
      let createdId = "";
      for (const log of receipt.logs) {
        try {
          const parsed = iface.parseLog(log);
          if (parsed && parsed.name === eventFragment.name) createdId = parsed.args.collectionId.toString();
        } catch { /* unrelated log */ }
      }
      if (!createdId) throw new Error("Transaction confirmed, but the collection ID event was not found.");
      setCollectionId(createdId);
      const details = await contract.getFunction(
        artifact.abi.find((item: any) => item.type === "function" && item.name === "getCollection").name
      )(BigInt(createdId));
      setCollectionInfo(details);
      setScreen("collection");
      setNotice("Collection created on BNB Testnet.");
    } catch (error: any) {
      setNotice(error?.shortMessage || error?.message || "Collection creation failed.");
    } finally { setBusy(false); }
  }

  async function openCollection() {
    if (!wallet || !contractReady || !/^\d+$/.test(collectionId) || Number(collectionId) < 1) return;
    setBusy(true);
    try {
      const browser = new BrowserProvider(wallet.provider);
      const contract = new Contract(sharedAddress, artifact.abi, browser);
      const getFragment = artifact.abi.find((item: any) => item.type === "function" && item.name === "getCollection");
      const details = await contract.getFunction(getFragment.name)(BigInt(collectionId));
      setCollectionInfo(details);
      setScreen("collection");
      setNotice("Collection loaded.");
    } catch (error: any) {
      setNotice(error?.shortMessage || error?.message || "Could not load this collection.");
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (!wallet?.provider || !onTestnet) return;
    refreshDeployment(new BrowserProvider(wallet.provider)).catch(() => setContractReady(false));
  }, [wallet?.address, wallet?.chainId]);

  const formatDate = (value: bigint) => new Date(Number(value) * 1000).toLocaleString();

  return <main className="shell wizard-shell">
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-mark">q</span> quietpool</a>
      <button className="connect" onClick={connectInjected} disabled={busy}>
        {wallet ? wallet.address.slice(0, 6) + "…" + wallet.address.slice(-4) : "Connect wallet"}
      </button>
    </header>

    <section className="intro wizard-intro">
      <p className="eyebrow">PRIVATE GROUP COLLECTIONS · BNB TESTNET</p>
      <h1>Collect together.<br/><em>Keep amounts private.</em></h1>
      <p className="lede">One shared contract. Independent collections. Individual contributions and totals remain encrypted; only the final outcome is revealed.</p>
      <p className="status" role="status">{notice}</p>
      {wallet && <p className="network">{onTestnet ? "BNB Testnet connected" : "Wrong network — switch to BNB Testnet"}</p>}
    </section>

    <section className="wizard-panel">
      {screen === "connect" && <article className="panel">
        <div className="step-no">STEP 1 OF 3</div>
        <h2>Connect your wallet</h2>
        <p>Connect on BNB Testnet to check or deploy the shared collection contract.</p>
        <button className="primary full" onClick={connectInjected} disabled={busy}>Connect browser wallet</button>
        <button className="secondary full" onClick={connectWalletConnect} disabled={busy}>Connect with WalletConnect</button>
      </article>}

      {screen === "setup" && <article className="panel">
        <div className="step-no">STEP 2 OF 3</div>
        <h2>Deploy the shared contract once</h2>
        <p>This deploys the compiled QuietPool build to its deterministic BNB Testnet address. Every visitor derives the same address from the same build and salt.</p>
        <p className="address">{sharedAddress || "Calculating deterministic address…"}</p>
        <button className="primary full" onClick={deploySharedContract} disabled={!wallet || !onTestnet || busy || !sharedAddress}>
          {busy ? "Deploying and verifying…" : "Deploy shared QuietPool"}
        </button>
        <small>Create remains locked until the on-chain runtime bytecode matches the compiled artifact, excluding only compiler-declared immutable slots.</small>
      </article>}

      {screen === "create" && <article className="panel">
        <div className="step-no">STEP 3 OF 3 · CONTRACT VERIFIED</div>
        <h2>Create a collection</h2>
        <p>Each collection gets its own public target and deadline, private contributions, outcome, withdrawal and refunds.</p>
        <label>Target (USDC)
          <input inputMode="decimal" placeholder="e.g. 300" value={target} onChange={e => setTarget(e.target.value)} />
        </label>
        <label>Deadline
          <select value={days} onChange={e => setDays(e.target.value)}>
            <option value="1">1 day</option><option value="3">3 days</option><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option>
          </select>
        </label>
        <button className="primary full" onClick={createCollection} disabled={!wallet || !onTestnet || !contractReady || !validTarget || busy}>Create collection</button>
        <small>Shared contract: {sharedAddress}</small>
        <button className="secondary full" onClick={() => setScreen("collection")}>Open an existing collection</button>
      </article>}

      {screen === "collection" && <article className="panel">
        <div className="step-no">COLLECTION {collectionId || "LOOKUP"}</div>
        {collectionInfo ? <>
          <h2>Collection details</h2>
          <dl className="details">
            <div><dt>Organiser</dt><dd>{collectionInfo[0]}</dd></div>
            <div><dt>Target</dt><dd>{(Number(collectionInfo[1]) / 1e6).toLocaleString()} USDC</dd></div>
            <div><dt>Deadline</dt><dd>{formatDate(collectionInfo[2])}</dd></div>
            <div><dt>Outcome</dt><dd>{["Pending", "TARGET_MET", "TARGET_NOT_MET"][Number(collectionInfo[3])] || "Unknown"}</dd></div>
          </dl>
        </> : <>
          <h2>Open a collection</h2>
          <label>Collection ID<input inputMode="numeric" placeholder="Collection ID" value={collectionId} onChange={e => setCollectionId(e.target.value)} /></label>
          <button className="primary full" onClick={openCollection} disabled={busy || !/^\d+$/.test(collectionId) || Number(collectionId) < 1}>Open collection</button>
        </>}
        <p>Contribution encryption, public reveal and settlement actions require the browser relayer integration and will remain unavailable until that integration is configured and tested.</p>
        <button className="secondary full" onClick={() => setScreen("create")}>Back to create</button>
      </article>}
    </section>

    <section className="privacy">
      <div><span className="privacy-dot"/><strong>Private</strong><p>Individual contribution amounts and the running total.</p></div>
      <div><span className="privacy-dot"/><strong>Public after deadline</strong><p>Only TARGET_MET or TARGET_NOT_MET.</p></div>
      <div><span className="privacy-dot"/><strong>Success condition</strong><p>Target reached plus at least three positive contributing wallet addresses.</p></div>
    </section>
    <footer>QuietPool · BNB Testnet · Zama FHEVM mock-tested · Not real-wallet validated</footer>
  </main>;
}

declare global { interface Window { ethereum?: any } }
