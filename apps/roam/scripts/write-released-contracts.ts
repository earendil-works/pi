// Writes `test/released-contracts.json`: what plugins are built against as this checkout has it
// (`contracts/contracts-now.ts`), under this checkout's version, with what every release since 1.12.0 served on each host. The release script runs it once it gave Pi Roam the
// new version, so the file is always the newest release's. It refuses a version the file has already: written in
// between, it would take a change for released. A release made on another branch (a hotfix) wrote its own: take that
// file from its tag. When what it reads of a type changes, it is written anew in a checkout of the release's tag, with
// these scripts copied there and its file deleted first.
//
//   npm run contracts:write

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { contractsNow } from "./contracts/contracts-now.ts";
import type { ServedNow } from "./contracts/served.ts";

const ROAM = new URL("../", import.meta.url);
const { version } = JSON.parse(readFileSync(new URL("package.json", ROAM), "utf8")) as { readonly version: string };
const FILE = fileURLToPath(new URL("test/released-contracts.json", ROAM));
type Written = { readonly release: string; readonly served: Readonly<Record<string, ServedNow>> };
const before = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as Written) : undefined;
if (before?.release === version) {
	console.error(
		`test/released-contracts.json is ${version}'s already: written again, it would hide what changed since. The release script writes it, with the next version.`,
	);
	process.exit(1);
}
const { contracts, types, serves } = await contractsNow();
// A line per contract and per type: a release's diff shows what changed, and the file stays small.
const lines = (table: object) =>
	Object.entries(table)
		.map(([key, value]) => `\t\t${JSON.stringify(key)}: ${JSON.stringify(value)}`)
		.join(",\n");
/** A release's served versions, a line per host and kind. */
const servedLines = (served: ServedNow) =>
	Object.entries(served)
		.map(
			([host, { objects, registries }]) =>
				`\t\t\t${JSON.stringify(host)}: {\n\t\t\t\t"objects": ${JSON.stringify(objects)},\n\t\t\t\t"registries": ${JSON.stringify(registries)}\n\t\t\t}`,
		)
		.join(",\n");
const everySince = Object.entries({ ...before?.served, [version]: serves })
	.map(([release, served]) => `\t\t${JSON.stringify(release)}: {\n${servedLines(served)}\n\t\t}`)
	.join(",\n");
const text = `{\n\t"release": ${JSON.stringify(version)},\n\t"served": {\n${everySince}\n\t},\n\t"contracts": {\n${lines(contracts)}\n\t},\n\t"types": {\n${lines(types)}\n\t}\n}\n`;
writeFileSync(FILE, text);
console.log(`test/released-contracts.json: ${Object.keys(contracts).length} contracts as of ${version}`);
