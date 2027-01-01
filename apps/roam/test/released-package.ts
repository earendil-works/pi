// Pi Roam's package as npm has each release (`haveReleased`), for the tests that build or read what an older plugin
// was written for. Each is fetched once per checkout, into `node_modules/.cache/pi-roam-released`, by the code that
// fetches it for a plugin; from then on no test asks the network.

import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { releasedModules as modulesOf } from "../scripts/contracts/released-packages.ts";
import { nodeNpm } from "../src/plugin-sources/commands.ts";
import { ContractPackages } from "../src/plugin-sources/contract-package.ts";

/** The folder of the releases' packages, each in one named by its version. */
export const RELEASED = fileURLToPath(new URL("../../../node_modules/.cache/pi-roam-released", import.meta.url));

/** A Pi newer than every release: nothing here is its own. */
const NONE = { version: "999.0.0", dir: "", shipped: false };

/** The releases' packages, as a Pi keeps those its plugins were written for. */
const PACKAGES = new ContractPackages({ running: NONE, store: RELEASED, npm: nodeNpm() });

/** Has the packages of `versions` in `RELEASED`; a test that needs one calls it first. */
export async function haveReleased(...versions: string[]): Promise<void> {
	for (const version of versions) await PACKAGES.fetch(version, context);
}

/** The modules `paths` (`plugins/harness/contract`) of `version`'s package on today's base: what an old plugin carries of them. */
export async function releasedModules<Path extends string>(
	version: string,
	...paths: readonly Path[]
): Promise<Readonly<Record<Path, Readonly<Record<string, unknown>>>>> {
	await haveReleased(version);
	return modulesOf(join(RELEASED, version), ...paths);
}
