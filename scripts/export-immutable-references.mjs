import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const artifact = JSON.parse(readFileSync("artifacts/contracts/QuietPool.sol/QuietPool.json", "utf8"));
const expectedRuntime = artifact.deployedBytecode.replace(/^0x/, "").toLowerCase();
const directory = "artifacts/build-info";
let immutableReferences;
for (const file of readdirSync(directory).filter(name => name.endsWith(".json"))) {
  const info = JSON.parse(readFileSync(join(directory, file), "utf8"));
  for (const contracts of Object.values(info.output?.contracts || {})) {
    const compiled = contracts.QuietPool?.evm?.deployedBytecode;
    if (compiled?.object?.toLowerCase() === expectedRuntime) {
      immutableReferences = compiled.immutableReferences;
    }
  }
}
if (!immutableReferences || Object.keys(immutableReferences).length === 0) {
  throw new Error("Could not find the exact QuietPool build-info record matching the imported Hardhat artifact.");
}
writeFileSync(
  "generated/QuietPoolImmutableReferences.json",
  JSON.stringify(immutableReferences, null, 2) + "\n"
);
console.log(`Exported ${Object.keys(immutableReferences).length} compiler immutable-reference entries matching the exact QuietPool artifact.`);
