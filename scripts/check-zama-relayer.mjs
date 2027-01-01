import { createPublicClient, http } from "viem";
import { bscTestnet as viemBscTestnet } from "viem/chains";
import { MemoryStorage, ZamaSDK } from "@zama-fhe/sdk";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { createConfig } from "@zama-fhe/sdk/viem";
import { node } from "@zama-fhe/sdk/node";

const rpcUrl = process.env.BSC_TESTNET_RPC_URL || "https://data-seed-prebsc-1-s1.bnbchain.org:8545";
const publicClient = createPublicClient({ chain: viemBscTestnet, transport: http(rpcUrl, { timeout: 30_000 }) });
const sdk = new ZamaSDK(createConfig({
  chains: [{ ...bscTestnet, network: rpcUrl }],
  publicClient,
  storage: new MemoryStorage(),
  relayers: { [bscTestnet.id]: node({ timeout: 180_000 }) }
}));

try {
  // SDK encryption only needs public chain/relayer access and caller addresses as
  // proof context. No wallet client, private key, signature, or transaction is used.
  const result = await sdk.encrypt({
    values: [{ value: 7n, type: "euint64" }],
    contractAddress: "0x0000000000000000000000000000000000000001",
    userAddress: "0x0000000000000000000000000000000000000002"
  });
  const handle = result.encryptedValues[0];
  if (typeof handle !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(handle)) {
    throw new Error("Zama relayer returned an invalid encrypted handle.");
  }
  if (typeof result.inputProof !== "string" || !/^0x[0-9a-fA-F]+$/.test(result.inputProof)) {
    throw new Error("Zama relayer returned an invalid input proof.");
  }
  console.log("PASS: official @zama-fhe/sdk generated an euint64 ciphertext and input proof through the BSC Testnet relayer without a wallet.");
} finally {
  sdk.terminate();
}
