import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const directory = "artifacts/build-info";
const files = readdirSync(directory).filter(file => file.endsWith(".json"));
let match;
for (const file of files) {
  const info = JSON.parse(readFileSync(join(directory, file), "utf8"));
  for (const contracts of Object.values(info.output?.contracts || {})) {
    if (contracts.QuietPool) {
      match = contracts.QuietPool.evm.deployedBytecode.immutableReferences;
    }
  }
}
if (!match || Object.keys(match).length === 0) {
  throw new Error("Solidity build info does not contain QuietPool immutable references.");
}
writeFileSync(
  "generated/QuietPoolImmutableReferences.json",
  JSON.stringify(match, null, 2) + "\n"
);
console.log("Exported compiled QuietPool immutable-reference map.");
