import { useEffect, useMemo, useState } from "react";
import {
  BrowserProvider, Contract, ContractFactory, concat, getBytes, getCreate2Address,
  hexlify, keccak256, parseUnits, formatUnits, formatEther, toUtf8Bytes
} from "ethers";
import EthereumProvider from "@walletconnect/ethereum-provider";
import QuietPoolArtifact from "../../artifacts/contracts/QuietPool.sol/QuietPool.json";
import ImmutableReferences from "../../generated/QuietPoolImmutableReferences.json";
import ConfidentialTokenArtifact from "../../artifacts/contracts/mocks/MockConfidentialToken.sol/MockConfidentialToken.json";
import ERC20Artifact from "../../artifacts/contracts/mocks/MockERC20.sol/MockERC20.json";
import { createFheAdapter } from "../fhe/adapter";

const E2E_MODE = import.meta.env.MODE === "e2e";
const CHAIN_ID = E2E_MODE ? 31337 : 97;
const RPC = E2E_MODE ? "http://127.0.0.1:4174/__test/rpc" : "https://data-seed-prebsc-1-s1.bnbchain.org:8545";
const TOKEN = E2E_MODE
  ? import.meta.env.VITE_QUIETPOOL_TEST_TOKEN
  : "0xbD875FBC6048461f703691793049Da082CeF9e78";
const CREATE2_DEPLOYER = E2E_MODE
  ? import.meta.env.VITE_QUIETPOOL_TEST_CREATE2_DEPLOYER
  : "0x4e59b44847b379578588920cA78FbF26c0B4956C";
const DEPLOYMENT_SALT = keccak256(toUtf8Bytes("quietpool-bsc-testnet-shared-collection-v1"));
const PROJECT_ID = "4c2bb4a1a3c984e84bd86d1ef0c155f8";
const BASE_URL = import.meta.env.BASE_URL;
const INITIAL_INVITE_ID = new URLSearchParams(window.location.search).get("collection") || "";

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
  const code = await provider.send("eth_getCode", [address, "latest"]);
  if (code === "0x") {
    (window as any).__QUIETPOOL_VERIFY_DEBUG = { address, codeEmpty: true };
    return false;
  }
  const immutableReferences = ImmutableReferences as Artifact["immutableReferences"];
  const actual = normalizeRuntime(code, immutableReferences);
  const expected = normalizeRuntime(artifact.deployedBytecode, immutableReferences);
  (window as any).__QUIETPOOL_VERIFY_DEBUG = {
    immutableReferenceKeys: Object.keys(immutableReferences || {}),
    actualLength: getBytes(actual).length,
    expectedLength: getBytes(expected).length,
    actualEqualsExpected: actual === expected
  };
  if (actual !== expected) {
    console.error("QuietPool runtime verification mismatch", {
      immutableReferenceKeys: Object.keys(immutableReferences || {}),
      actualLength: getBytes(actual).length,
      expectedLength: getBytes(expected).length,
      actualPrefix: actual.slice(0, 80),
      expectedPrefix: expected.slice(0, 80)
    });
  }
  return actual === expected;
}

export default function App() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Connect a wallet to begin.");
  const [feeEstimate, setFeeEstimate] = useState<string | null>(null);
  const [screen, setScreen] = useState<"connect" | "setup" | "create" | "collection">(INITIAL_INVITE_ID ? "collection" : "connect");
  const [contractReady, setContractReady] = useState(false);
  const [sharedAddress, setSharedAddress] = useState("");
  const [target, setTarget] = useState("");
  const [days, setDays] = useState("7");
  const [collectionId, setCollectionId] = useState(INITIAL_INVITE_ID);
  const [collectionInfo, setCollectionInfo] = useState<any>(null);
  const [fheSdk, setFheSdk] = useState<any>(null);
  const [amount, setAmount] = useState("");
  const [myContribution, setMyContribution] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);

  const validTarget = useMemo(() => /^\d+(\.\d{1,6})?$/.test(target) && Number(target) > 0, [target]);
  const onTestnet = wallet?.chainId === CHAIN_ID;

  function transactionError(error: any, fallback: string) {
    if (error?.code === 4001 || error?.code === "ACTION_REJECTED" ||
        error?.info?.error?.code === 4001 || error?.error?.code === 4001) {
      return "Transaction rejected in your wallet. Nothing was submitted.";
    }
    if (error?.code === "INSUFFICIENT_FUNDS" || error?.error?.code === "INSUFFICIENT_FUNDS") {
      return "Insufficient BNB to cover the network fee. Add test BNB and retry.";
    }
    return error?.shortMessage || error?.reason || error?.info?.error?.message ||
      error?.error?.message || error?.message || fallback;
  }

  async function sendEstimatedTransaction(
    provider: BrowserProvider,
    signer: any,
    request: any,
    label: string
  ) {
    const gasEstimate = await provider.estimateGas({ ...request, from: wallet?.address });
    const feeData = await provider.getFeeData();
    const feePerGas = feeData.maxFeePerGas ?? feeData.gasPrice;
    if (!feePerGas) throw new Error("Could not estimate the BNB gas price. No transaction was sent.");
    const expectedFee = gasEstimate * feePerGas;
    const estimateText = `Expected gas fee before ${label}: ~${formatEther(expectedFee)} BNB (${gasEstimate.toString()} gas).`;
    setFeeEstimate(estimateText);
    setNotice(estimateText + " Confirm in your wallet.");
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return signer.sendTransaction({
      ...request,
      gasLimit: gasEstimate + gasEstimate / 5n
    });
  }

  async function refreshDeployment(provider: BrowserProvider) {
    const plan = await deploymentPlan();
    setSharedAddress(plan.address);
    const ready = await verifyDeployment(provider, plan.address);
    setContractReady(ready);
    return ready;
  }

  async function configureFheSdk(provider: any) {
    fheSdk?.terminate?.();
    const nextSdk = await createFheAdapter(provider);
    setFheSdk(nextSdk);
    document.documentElement.dataset.quietpoolFheSdk = "ready";
    if (new URLSearchParams(window.location.search).get("sdk-smoke") === "1") {
      (window as any).__quietpoolFheSmoke = async () => {
        const plan = await deploymentPlan();
        const encrypted = await nextSdk.encrypt({
          values: [{ value: 1000000n, type: "euint64" }],
          contractAddress: plan.address,
          userAddress: "0x0000000000000000000000000000000000000001"
        });
        return {
          encryptedValueCount: encrypted.encryptedValues?.length || 0,
          inputProofBytes: typeof encrypted.inputProof === "string" ? (encrypted.inputProof.length - 2) / 2 : 0
        };
      };
    }
    return nextSdk;
  }

  async function attach(provider: any) {
    const browser = new BrowserProvider(provider);
    const accounts = await browser.send("eth_requestAccounts", []);
    const network = await browser.getNetwork();
    const next = { provider, address: accounts[0], chainId: Number(network.chainId) };
    setWallet(next);
    if (Number(network.chainId) === CHAIN_ID) {
      await configureFheSdk(provider);
      const ready = await refreshDeployment(browser);
      setScreen(INITIAL_INVITE_ID ? "collection" : ready ? "create" : "setup");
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
        metadata: {
          name: "QuietPool",
          description: "Private group collections on BNB Chain, powered by Zama FHE.",
          url: new URL(BASE_URL, window.location.origin).toString(),
          icons: [new URL("quietpool-icon.svg", new URL(BASE_URL, window.location.origin)).toString()]
        },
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
        const tx = await sendEstimatedTransaction(browser, signer, { to: CREATE2_DEPLOYER, data: concat([DEPLOYMENT_SALT, plan.initCode]) }, "Shared contract deployment");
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
      setNotice(transactionError(error, "Shared contract deployment failed. Check the network, gas balance and deployment proxy."));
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
      const latestBlock = await browser.getBlock("latest");
      if (!latestBlock) throw new Error("Could not read the latest BNB block timestamp.");
      const deadline = BigInt(latestBlock.timestamp + Number(days) * 86400);
      const createRequest = await contract.getFunction(createFragment.name).populateTransaction(targetUnits, deadline);
      const tx = await sendEstimatedTransaction(browser, signer, createRequest, "Collection creation");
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
      setNotice(transactionError(error, "Collection creation failed. No collection was created."));
    } finally { setBusy(false); }
  }

  async function wrapUnderlying() {
    if (!wallet || !contractReady || !/^\d+(\.\d{1,6})?$/.test(amount) || Number(amount) <= 0 || busy) return;
    setBusy(true);
    try {
      const browser = new BrowserProvider(wallet.provider);
      const signer = await browser.getSigner();
      const wrapper = new Contract(TOKEN, ConfidentialTokenArtifact.abi, signer);
      const underlyingFragment = ConfidentialTokenArtifact.abi.find((item: any) => item.type === "function" && item.name === "underlying");
      const wrapFragment = ConfidentialTokenArtifact.abi.find((item: any) => item.type === "function" && item.name === "wrap");
      if (!underlyingFragment || !wrapFragment) throw new Error("The compiled confidential-token ABI does not expose the ERC-7984 wrapper functions.");
      const underlyingAddress = await wrapper.getFunction(underlyingFragment.name!)();
      const underlying = new Contract(underlyingAddress, ERC20Artifact.abi, signer);
      const decimalsFragment = ERC20Artifact.abi.find((item: any) => item.type === "function" && item.name === "decimals");
      const allowanceFragment = ERC20Artifact.abi.find((item: any) => item.type === "function" && item.name === "allowance");
      const approveFragment = ERC20Artifact.abi.find((item: any) => item.type === "function" && item.name === "approve");
      if (!decimalsFragment || !allowanceFragment || !approveFragment) throw new Error("The compiled underlying-token ABI is missing ERC-20 approval methods.");
      const decimals = Number(await underlying.getFunction(decimalsFragment.name)());
      const amountUnits = parseUnits(amount, decimals);
      const allowance = await underlying.getFunction(allowanceFragment.name)(wallet.address, TOKEN);
      if (allowance < amountUnits) {
        try {
          const approvalRequest = await underlying.getFunction(approveFragment.name).populateTransaction(TOKEN, amountUnits);
          const approvalTx = await sendEstimatedTransaction(browser, signer, approvalRequest, "Underlying USDC approval");
          await approvalTx.wait();
        } catch (error: any) {
          setNotice("USDC approval failed: " + transactionError(error, "The underlying-token approval was not confirmed.") + " No wrap was submitted.");
          return;
        }
      }
      const wrapRequest = await wrapper.getFunction(wrapFragment.name!).populateTransaction(wallet.address, amountUnits);
      const wrapTx = await sendEstimatedTransaction(browser, signer, wrapRequest, "Wrap into confidential USDC");
      await wrapTx.wait();
      setNotice("USDC wrapped into confidential USDC. You can now approve QuietPool and contribute.");
    } catch (error: any) {
      setNotice("USDC wrapping failed: " + transactionError(error, "The wrap was not confirmed.") + " No contribution was submitted.");
    } finally { setBusy(false); }
  }

  async function approveConfidentialToken() {
    if (!wallet || !contractReady || busy) return;
    setBusy(true);
    try {
      const browser = new BrowserProvider(wallet.provider);
      const signer = await browser.getSigner();
      const token = new Contract(TOKEN, ConfidentialTokenArtifact.abi, signer);
      const setOperatorFragment = ConfidentialTokenArtifact.abi.find((item: any) => item.type === "function" && item.name === "setOperator");
      if (!setOperatorFragment) throw new Error("setOperator is missing from the compiled ERC-7984 token ABI.");
      const setOperator = token.getFunction(setOperatorFragment.name!);
      const latestBlock = await browser.getBlock("latest");
      if (!latestBlock) throw new Error("Could not read the latest BNB block timestamp.");
      const expiry = BigInt(latestBlock.timestamp + 365 * 86400);
      const approvalRequest = await setOperator.populateTransaction(sharedAddress, expiry);
      const tx = await sendEstimatedTransaction(browser, signer, approvalRequest, "Confidential-token approval");
      await tx.wait();
      setNotice("QuietPool approved for confidential USDC. You can now contribute.");
    } catch (error: any) {
      setNotice("QuietPool approval failed: " + transactionError(error, "The confidential-token approval was not confirmed.") + " Your contribution has not been submitted.");
    } finally { setBusy(false); }
  }

  async function contribute() {
    if (!wallet || !fheSdk || !contractReady || !/^\d+(\.\d{1,6})?$/.test(amount) || Number(amount) <= 0 || busy) return;
    setBusy(true);
    try {
      const browser = new BrowserProvider(wallet.provider);
      const signer = await browser.getSigner();
      const contract = new Contract(sharedAddress, artifact.abi, signer);
      const encrypted = await fheSdk.encrypt({
        values: [{ value: parseUnits(amount, 6), type: "euint64" }],
        contractAddress: sharedAddress,
        userAddress: wallet.address
      });
      const fragment = artifact.abi.find((item: any) => item.type === "function" && item.name === "contribute");
      if (!fragment) throw new Error("contribute is missing from the compiled QuietPool ABI.");
      const contributionRequest = await contract.getFunction(fragment.name).populateTransaction(BigInt(collectionId), encrypted.encryptedValues[0], encrypted.inputProof);
      const tx = await sendEstimatedTransaction(browser, signer, contributionRequest, "Encrypted contribution");
      setNotice("Encrypted contribution submitted. The amount and aggregate remain encrypted.");
      await tx.wait();
      setAmount("");
      setMyContribution(null);
      setNotice("Encrypted contribution confirmed on BNB Testnet.");
    } catch (error: any) {
      setNotice(transactionError(error, "Encrypted contribution failed. No contribution was recorded."));
    } finally { setBusy(false); }
  }

  async function decryptMyContribution() {
    if (!wallet || !fheSdk || !collectionId || busy) return;
    setBusy(true);
    try {
      const browser = new BrowserProvider(wallet.provider);
      const contract = new Contract(sharedAddress, artifact.abi, browser);
      const fragment = artifact.abi.find((item: any) => item.type === "function" && item.name === "getMyContributionHandle");
      if (!fragment) throw new Error("getMyContributionHandle is missing from the compiled ABI.");
      const handle = await contract.getFunction(fragment.name)(BigInt(collectionId), { from: wallet.address });
      const decrypted = await fheSdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: sharedAddress }]);
      const clear = decrypted[handle];
      if (typeof clear !== "bigint") throw new Error("Zama returned no bigint for your contribution.");
      setMyContribution(formatUnits(clear, 6));
      setNotice("Your contribution was decrypted locally with your wallet-authorized permit.");
    } catch (error: any) {
      setNotice(error?.shortMessage || error?.message || "User-authorized decryption failed.");
    } finally { setBusy(false); }
  }

  async function finalizeAndReveal() {
    if (!wallet || !fheSdk || !collectionId || busy) return;
    setBusy(true);
    try {
      const browser = new BrowserProvider(wallet.provider);
      const signer = await browser.getSigner();
      const contract = new Contract(sharedAddress, artifact.abi, signer);
      const finalizeFragment = artifact.abi.find((item: any) => item.type === "function" && item.name === "finalize");
      const finalizeRequest = await contract.getFunction(finalizeFragment.name).populateTransaction(BigInt(collectionId));
      const finalizeTx = await sendEstimatedTransaction(browser, signer, finalizeRequest, "Collection finalization");
      setNotice("Finalization requested. Waiting for encrypted outcome computation…");
      await finalizeTx.wait();
      const handleFragment = artifact.abi.find((item: any) => item.type === "function" && item.name === "getSuccessHandle");
      const handle = await contract.getFunction(handleFragment.name)(BigInt(collectionId));
      const publicResult = await fheSdk.decryption.decryptPublicValues([handle]);
      const clear = publicResult.clearValues[handle];
      if (typeof clear !== "boolean") throw new Error("Zama public decryption did not return a boolean outcome.");
      const revealFragment = artifact.abi.find((item: any) => item.type === "function" && item.name === "revealOutcome");
      const revealRequest = await contract.getFunction(revealFragment.name).populateTransaction(
        BigInt(collectionId), clear, [handle], publicResult.abiEncodedClearValues, publicResult.decryptionProof
      );
      const revealTx = await sendEstimatedTransaction(browser, signer, revealRequest, "Public outcome reveal");
      setNotice("Public decryption proof submitted. Waiting for on-chain signature verification…");
      await revealTx.wait();
      setOutcome(clear ? "TARGET_MET" : "TARGET_NOT_MET");
      setNotice("Outcome publicly revealed and verified on-chain with Zama's decryption proof.");
    } catch (error: any) {
      setNotice(transactionError(error, "Finalization or public reveal failed. The collection state has not been confirmed."));
    } finally { setBusy(false); }
  }

  async function withdraw() {
    if (!wallet || !collectionId || busy) return;
    setBusy(true);
    try {
      const browser = new BrowserProvider(wallet.provider);
      const signer = await browser.getSigner();
      const contract = new Contract(sharedAddress, artifact.abi, signer);
      const fragment = artifact.abi.find((item: any) => item.type === "function" && item.name === "withdraw");
      const txRequest = await contract.getFunction(fragment.name).populateTransaction(BigInt(collectionId));
      const tx = await sendEstimatedTransaction(browser, signer, txRequest, "Collection settlement");
      await tx.wait();
      setNotice("Collection total withdrawn by the organiser.");
    } catch (error: any) { setNotice(transactionError(error, "Withdrawal failed. The collection funds were not withdrawn.")); }
    finally { setBusy(false); }
  }

  async function claimRefund() {
    if (!wallet || !collectionId || busy) return;
    setBusy(true);
    try {
      const browser = new BrowserProvider(wallet.provider);
      const signer = await browser.getSigner();
      const contract = new Contract(sharedAddress, artifact.abi, signer);
      const fragment = artifact.abi.find((item: any) => item.type === "function" && item.name === "claimRefund");
      const refundRequest = await contract.getFunction(fragment.name).populateTransaction(BigInt(collectionId));
      const tx = await sendEstimatedTransaction(browser, signer, refundRequest, "Contributor refund");
      await tx.wait();
      setNotice("Your confidential contribution refund has been claimed.");
    } catch (error: any) { setNotice(transactionError(error, "Refund claim failed. Your refund has not been confirmed.")); }
    finally { setBusy(false); }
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

  useEffect(() => {
    if (wallet && onTestnet && contractReady && INITIAL_INVITE_ID && !collectionInfo) {
      openCollection();
    }
  }, [wallet?.address, contractReady]);

  async function copyInviteLink() {
    const url = new URL(BASE_URL, window.location.origin);
    url.searchParams.set("collection", collectionId);
    await navigator.clipboard.writeText(url.toString());
    setNotice("Private collection invite link copied.");
  }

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
      {feeEstimate && <p className="fee-estimate" aria-label="Expected gas fee">{feeEstimate}</p>}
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
          <button className="secondary full" onClick={copyInviteLink}>Copy collection invite link</button>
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
        <label>Contribution amount (USDC)
          <input inputMode="decimal" placeholder="e.g. 25" value={amount} onChange={e => setAmount(e.target.value)} />
        </label>
        <button className="secondary full" onClick={wrapUnderlying} disabled={busy || !contractReady || !/^\d+(\.\d{1,6})?$/.test(amount) || Number(amount) <= 0}>Wrap amount into confidential USDC</button>
        <button className="secondary full" onClick={approveConfidentialToken} disabled={busy || !contractReady}>Approve QuietPool</button>
        <button className="primary full" onClick={contribute} disabled={busy || !fheSdk || !/^\d+(\.\d{1,6})?$/.test(amount) || Number(amount) <= 0}>Encrypt & contribute</button>
        <button className="secondary full" onClick={decryptMyContribution} disabled={busy || !fheSdk}>Decrypt my contribution (private)</button>
        {myContribution !== null && <p className="status">Your decrypted contribution: {myContribution} USDC</p>}
        <button className="secondary full" onClick={finalizeAndReveal} disabled={busy || !fheSdk}>Finalize & publicly reveal outcome</button>
        {outcome && <p className="status">Public outcome: {outcome}</p>}
        <button className="secondary full" onClick={withdraw} disabled={busy}>Withdraw successful collection (organiser)</button>
        <button className="secondary full" onClick={claimRefund} disabled={busy}>Claim refund (failed collection)</button>
        <small>Encrypted contribution input uses Zama browser FHE. Private decryption requires your wallet permit. Public outcome reveal submits the relayer proof to QuietPool for on-chain verification.</small>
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
