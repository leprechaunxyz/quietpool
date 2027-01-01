export async function createFheAdapter(provider: any) {
  const [ethersAdapter, coreSdk, webRelayer, chainPresets] = await Promise.all([
    import("@zama-fhe/sdk/ethers"),
    import("@zama-fhe/sdk"),
    import("@zama-fhe/sdk/web"),
    import("@zama-fhe/sdk/chains")
  ]);
  return new coreSdk.ZamaSDK(ethersAdapter.createConfig({
    chains: [chainPresets.bscTestnet],
    ethereum: provider,
    relayers: { [chainPresets.bscTestnet.id]: webRelayer.web() }
  }));
}
