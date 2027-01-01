import { JsonRpcProvider } from "ethers";
import { MemoryStorage, ZamaSDK, createConfig } from "@zama-fhe/sdk";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { EthersProvider } from "@zama-fhe/sdk/ethers";
import { node } from "@zama-fhe/sdk/node";

const rpcUrl = process.env.BSC_TESTNET_RPC_URL || "https://data-seed-prebsc-1-s1.bnbchain.org:8545";
const readProvider = new JsonRpcProvider(rpcUrl);
const provider = new EthersProvider({ provider: readProvider });
const sdk = new ZamaSDK(createConfig({
  chains: [{ ...bscTestnet, network: rpcUrl }],
  provider,
  storage: new MemoryStorage(),
  relayers: { [bscTestnet.id]: node({ timeout: 180_000 }) }
}));

try {
  // This uses only a public RPC provider and Zama's real Node relayer transport.
  // No wallet client, signer, private key, signature, or transaction is involved.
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
  console.log("PASS: official @zama-fhe/sdk generated an euint64 ciphertext and input proof through the BSC Testnet relayer without a wallet or signer.");
} finally {
  sdk.terminate();
  readProvider.destroy();
}
