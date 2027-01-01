// A plugin written for an earlier release as it is on a Pi that installed it (`installed`): its files, with the contract
// files of the Pi Roam it pins in its `node_modules`.

import assert from "node:assert/strict";
import { cp } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { contractPackages, placeContracts } from "../src/plugin-sources/contract-package.ts";

/** The releases' contract files this checkout brings. */
const RELEASED = fileURLToPath(new URL("../released", import.meta.url));

/** The plugin in folder `name` of `plugins-by-release/` installed into folder `root`; its folder there. */
export async function installed(name: string, root: string, scratch: string): Promise<string> {
	const dir = join(root, basename(name));
	await cp(fileURLToPath(new URL(`./plugins-by-release/${name}`, import.meta.url)), dir, { recursive: true });
	const placed = await placeContracts(dir, contractPackages(scratch, RELEASED, undefined, assert.fail), context);
	assert.equal(placed.length, 1, `${name} pins a Pi Roam`);
	return dir;
}
