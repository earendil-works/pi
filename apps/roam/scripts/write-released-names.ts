// Writes `test/released-names/<release>.json`, what every name a release's plugins import stands for in it
// (`contracts/released-names.ts`), and the release's entry in `moved.json`: what moves after it is listed there. The
// release script runs it once it gave Pi Roam the new version; what is written of a release is never written again, and a
// patch release writes nothing: no name moves in one.
//
//   npm run contracts:write                                this checkout's, under its version
//   node scripts/write-released-names.ts --from <folder>   an installed release's (`node_modules/@earendil-works/pi-roam`),
//                                                          without `--conditions=source`: it runs its compiled code

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type Moved, releaseOf } from "../src/release-contracts.ts";
import { loadPageModules } from "./contracts/page-modules.ts";
import { releasedNames } from "./contracts/released-names.ts";

const ROAM = fileURLToPath(new URL("../", import.meta.url));
const { values } = parseArgs({ options: { from: { type: "string" } } });
const dir = values.from ?? ROAM;
const { version } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { readonly version: string };
const release = releaseOf(version);
const file = join(ROAM, "test", "released-names", `${release}.json`);
if (existsSync(file)) {
	console.log(`test/released-names/${release}.json is written already: a patch release has its minor one's names.`);
	process.exit(0);
}
loadPageModules();
const names = await releasedNames({ dir, compiled: values.from !== undefined });
writeFileSync(file, `${JSON.stringify(names, undefined, "\t")}\n`);
const MOVED = join(ROAM, "moved.json");
const moved = JSON.parse(readFileSync(MOVED, "utf8")) as Moved;
if (!(release in moved)) writeFileSync(MOVED, `${JSON.stringify({ ...moved, [release]: {} }, undefined, "\t")}\n`);
const count = Object.values(names).reduce((sum, each) => sum + Object.keys(each).length, 0);
console.log(`test/released-names/${release}.json: ${count} names of ${Object.keys(names).length} modules`);
// The page's modules keep timers.
process.exit(0);
