import { JsonRpcProvider } from "ethers";
import { MemoryStorage, RelayerRequestFailedError, ZamaSDK, createConfig } from "@zama-fhe/sdk";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { EthersProvider } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";

const rpcUrl = process.env.BSC_TESTNET_RPC_URL || "https://data-seed-prebsc-1-s1.bnbchain.org:8545";
const rpc = new JsonRpcProvider(rpcUrl, 97, { staticNetwork: true });
const provider = new EthersProvider({ provider: rpc });
const sdk = new ZamaSDK(createConfig({
  chains: [{ ...bscTestnet, network: rpcUrl }],
  provider,
  storage: new MemoryStorage(),
  relayers: { [bscTestnet.id]: node({ timeout: 30_000 }) }
}));

try {
  // Public decryption requires no wallet, signer, keypair, or signature. A zero
  // handle is deliberately invalid: an HTTP-level SDK rejection proves the SDK
  // reached the configured BSC Testnet relayer without needing a real ciphertext.
  try {
    await sdk.decryption.decryptPublicValues(["0x" + "00".repeat(32)]);
    throw new Error("Unexpectedly decrypted a zero handle; the probe must be invalid.");
  } catch (error) {
    if (error instanceof RelayerRequestFailedError && typeof error.statusCode === "number") {
      console.log(`PASS: official @zama-fhe/sdk reached the BSC Testnet relayer without a wallet; relayer returned HTTP ${error.statusCode} for the intentionally invalid zero handle.`);
    } else {
      throw error;
    }
  }
} finally {
  sdk.terminate();
  rpc.destroy();
}
