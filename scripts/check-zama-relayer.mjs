import { JsonRpcProvider } from "ethers";
import { MemoryStorage, ZamaSDK, createConfig } from "@zama-fhe/sdk";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { EthersProvider } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";

const rpcUrl = process.env.BSC_TESTNET_RPC_URL || "https://data-seed-prebsc-1-s1.bnbchain.org:8545";
const chain = { ...bscTestnet, network: rpcUrl };
const rpc = new JsonRpcProvider(rpcUrl, 97, { staticNetwork: true });
const provider = new EthersProvider({ provider: rpc });
const silentLogger = {
  error() {}, warn() {}, info() {}, debug() {}, warnAlways() {}
};

// Construct the real SDK in read-only mode first. No signer or walletClient is
// supplied; this also applies the SDK's required process-wide FHE runtime config.
const sdk = new ZamaSDK(createConfig({
  chains: [chain],
  provider,
  storage: new MemoryStorage(),
  relayers: { [chain.id]: node({ timeout: 240_000 }) }
}));
const relayer = node({ timeout: 240_000 }).createRelayer(chain, silentLogger);

try {
  // Fetching the public FHE key exercises the official SDK's actual BSC Testnet
  // relayer transport without a wallet, signer, private key, signature, or tx.
  const keyBytes = await relayer.fetchFheEncryptionKeyBytes({
    options: { timeout: 240_000 }
  });
  console.log("Key response fields:", Object.fromEntries(Object.entries(keyBytes ?? {}).map(([k, v]) => [k, { type: typeof v, ctor: v?.constructor?.name, length: v?.length, byteLength: v?.byteLength, keys: Object.keys(v ?? {}) }])));
  const publicKeyLength = keyBytes?.publicKeyBytes?.byteLength ?? keyBytes?.publicKeyBytes?.length ?? 0;
  const crsLength = keyBytes?.crsBytes?.byteLength ?? keyBytes?.crsBytes?.length ?? 0;
  if (publicKeyLength === 0 || crsLength === 0) {
    throw new Error("BSC Testnet relayer returned incomplete FHE key material.");
  }
  console.log(`PASS: official @zama-fhe/sdk fetched BSC Testnet FHE key material without a wallet (public key: ${publicKeyLength} bytes; CRS: ${crsLength} bytes).`);
} finally {
  relayer.dispose?.();
  sdk.terminate();
  rpc.destroy();
}
