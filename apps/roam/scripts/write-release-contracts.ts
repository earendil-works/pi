// Writes `released/<version>.json.gz`, the contract files of a release as plugins written for it are built with them
// (`src/plugin-sources/contract-files.ts`), and `test/released-names/<version>.json`, what every name of it stood for
// (`contracts/released-names.ts`). The release script runs it once Pi Roam has the new version and is built; what is
// written of a release is never written again.
//
//   npm run contracts:release                                 this checkout's `dist`, under its version
//   node scripts/write-release-contracts.ts --from <folder>   an installed release's (`node_modules/@earendil-works/pi-roam`)

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { contractFiles } from "../src/plugin-sources/contract-files.ts";
import { loadPageModules } from "./contracts/page-modules.ts";
import { releasedNames } from "./contracts/released-names.ts";

const ROAM = fileURLToPath(new URL("../", import.meta.url));
const { values } = parseArgs({ options: { from: { type: "string" } } });
const dir = values.from ?? ROAM;
const { version } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { readonly version: string };
const file = join(ROAM, "released", `${version}.json.gz`);
if (existsSync(file)) {
	console.error(`released/${version}.json.gz is written already: plugins written for ${version} are built with it.`);
	process.exit(1);
}
const files = await contractFiles(dir);
mkdirSync(join(ROAM, "released"), { recursive: true });
// Sorted, so the same files pack the same.
const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
writeFileSync(file, gzipSync(JSON.stringify(sorted), { level: 9 }));
loadPageModules();
const names = await releasedNames({ dir, compiled: true });
writeFileSync(join(ROAM, "test", "released-names", `${version}.json`), `${JSON.stringify(names, undefined, "\t")}\n`);
console.log(`released/${version}.json.gz: ${Object.keys(files).length} files`);
// The page's modules keep timers.
process.exit(0);
