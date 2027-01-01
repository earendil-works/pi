// A plugin written for an earlier release as it is on a Pi that installed it (`installed`): its files, linked to the
// Pi Roam it pins.

import { cp } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { haveReleased, releasedPackages } from "./released-package.ts";

/** The plugin in folder `name` of `plugins-by-release/` installed into folder `root`; its folder there. */
export async function installed(name: string, root: string): Promise<string> {
	const dir = join(root, basename(name));
	await cp(fileURLToPath(new URL(`./plugins-by-release/${name}`, import.meta.url)), dir, { recursive: true });
	await haveReleased(...(await releasedPackages.link(dir)));
	return dir;
}
