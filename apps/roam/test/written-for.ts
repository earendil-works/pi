// A plugin written for an earlier release as its author has it (`installed`): its files, and the Pi Roam it pins in its
// `node_modules`, as `npm install` puts it there.

import { cp, mkdir, symlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { haveReleased, RELEASED } from "./released-package.ts";

/** The plugin in folder `name` (`<release>/<plugin>`) of `plugins-by-release/` in folder `root`; its folder there. */
export async function installed(name: string, root: string): Promise<string> {
	const [release] = name.split("/");
	const dir = join(root, basename(name));
	await cp(fileURLToPath(new URL(`./plugins-by-release/${name}`, import.meta.url)), dir, { recursive: true });
	await haveReleased(release!);
	await mkdir(join(dir, "node_modules", "@earendil-works"), { recursive: true });
	await symlink(join(RELEASED, release!), join(dir, "node_modules", "@earendil-works", "pi-roam"), "junction");
	return dir;
}
