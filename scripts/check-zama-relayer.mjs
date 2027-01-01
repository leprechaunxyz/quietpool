import { bscTestnet } from "@zama-fhe/sdk/chains";
import { node } from "@zama-fhe/sdk/node";

const rpcUrl = process.env.BSC_TESTNET_RPC_URL || "https://data-seed-prebsc-1-s1.bnbchain.org:8545";
const chain = { ...bscTestnet, network: rpcUrl };
const silentLogger = {
  error() {}, warn() {}, info() {}, debug() {}, warnAlways() {}
};
const relayer = node({ timeout: 240_000 }).createRelayer(chain, silentLogger);

try {
  // Call the official SDK's real Node relayer transport directly. Fetching the
  // FHE public encryption key exercises the configured BSC Testnet relayer
  // without a wallet, signer, private key, signature, contract, or transaction.
  const keyBytes = await relayer.fetchFheEncryptionKeyBytes({
    options: { timeout: 240_000 }
  });
  if (!(keyBytes instanceof Uint8Array) || keyBytes.length === 0) {
    throw new Error("BSC Testnet relayer returned an empty FHE public key.");
  }
  console.log(`PASS: official @zama-fhe/sdk connected to the BSC Testnet relayer without a wallet and fetched ${keyBytes.length} bytes of FHE public encryption key material.`);
} finally {
  relayer.dispose?.();
}
