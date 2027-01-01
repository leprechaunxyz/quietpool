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
  const publicKeyBytes = keyBytes?.publicKeyBytes?.bytes;
  const crsBytes = keyBytes?.crsBytes?.bytes;
  const byteLength = (value) => value?.byteLength ?? value?.length ?? 0;
  const publicKeyLength = byteLength(publicKeyBytes);
  const crsLength = byteLength(crsBytes);
  if (
    publicKeyLength === 0 ||
    crsLength === 0 ||
    keyBytes?.metadata?.chainId !== 97 ||
    keyBytes?.metadata?.relayerUrl !== chain.relayerUrl
  ) {
    throw new Error("BSC Testnet relayer returned incomplete or mismatched FHE key material.");
  }
  console.log(`PASS: official @zama-fhe/sdk fetched BSC Testnet FHE key material without a wallet (public key: ${publicKeyLength} bytes; CRS: ${crsLength} bytes; relayer: ${keyBytes.metadata.relayerUrl}; chain: ${keyBytes.metadata.chainId}).`);
} finally {
  relayer.dispose?.();
  sdk.terminate();
  rpc.destroy();
}
