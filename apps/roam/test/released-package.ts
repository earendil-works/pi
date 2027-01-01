// Pi Roam's package as npm has each release (`releasedPackages`), for the tests that build or read what an older plugin
// was written for. Each is fetched once per checkout, into `node_modules/.cache/pi-roam-released`, by the code that
// fetches it for a plugin; from then on no test asks the network. `npm run contracts:fetch` has them there beforehand.

import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { nodeNpm } from "../src/plugin-sources/commands.ts";
import { ContractPackages } from "../src/plugin-sources/contract-package.ts";

/** The folder of the releases' packages, each in one named by its version. */
export const RELEASED = fileURLToPath(new URL("../../../node_modules/.cache/pi-roam-released", import.meta.url));

/** The releases' packages, as a Pi of any version keeps those its plugins were written for. */
export const releasedPackages = new ContractPackages(RELEASED, "999.0.0", nodeNpm());

/** Has the packages of `versions` in `RELEASED`; a test that needs one calls it first. */
export async function haveReleased(...versions: string[]): Promise<void> {
	for (const version of versions) await releasedPackages.fetch(version, context);
}
