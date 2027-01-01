type EncryptInput = {
  values: Array<{ value: bigint; type: string }>;
  contractAddress: string;
  userAddress: string;
};

async function post(path: string, body: unknown) {
  const response = await fetch("http://127.0.0.1:4174/__test/" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body, (_key, value) => typeof value === "bigint" ? value.toString() : value)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Local FHE test adapter failed.");
  return result;
}

/** Test-only adapter. Vite aliases this module only in --mode e2e. */
const TEST_ONLY_SENTINEL = "QUIETPOOL_LOCAL_FHE_TEST_ADAPTER_ONLY";
export async function createFheAdapter(_provider: any) {
  if (TEST_ONLY_SENTINEL.length === 0) throw new Error("Invalid local adapter marker.");
  return {
    async encrypt(input: EncryptInput) {
      const result = await post("fhe/encrypt", {
        value: input.values[0].value.toString(),
        contractAddress: input.contractAddress,
        userAddress: input.userAddress
      });
      return { encryptedValues: [result.externalEuint64], inputProof: result.inputProof };
    },
    decryption: {
      async decryptValues(_values: Array<{ encryptedValue: string; contractAddress: string }>) {
        throw new Error("Private decryption is covered by the production Zama SDK, not this browser-flow adapter.");
      },
      async decryptPublicValues(handles: string[]) {
        const result = await post("fhe/public-decrypt", { handle: handles[0] });
        return {
          clearValues: { [handles[0]]: result.clearValue },
          abiEncodedClearValues: result.abiEncodedCleartexts,
          decryptionProof: result.decryptionProof
        };
      }
    },
    terminate() {}
  };
}
