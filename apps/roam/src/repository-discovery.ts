// One repository discovered on its own, as Chord's discovery finds it in a root: what a staged plugin source, a plugin
// under test and a scaffolded plugin's check see before the repository is in any root of the Pi.

import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { type Discovery, discoverPlugins } from "@earendil-works/chord/plugins";

/**
 * The repository in `dir` discovered as `discoverPlugins` discovers it in a root: linked as `name` (its folder's name by
 * default) into a scratch root of its own, removed after. Its plugins are named `<name>` or `<name>/<path>` (their real
 * folders as found), its problems carry their real paths; the plugins' `root` is the scratch root's, gone by then.
 */
export async function discoverOneRepository(
	dir: string,
	kinds: readonly string[],
	context: Context,
	name: string = basename(dir),
): Promise<Discovery> {
	const root = await mkdtemp(join(tmpdir(), "pi-roam-repository-"));
	try {
		// Windows makes a symbolic link only with a privilege most people lack; a junction needs none.
		await symlink(dir, join(root, name), process.platform === "win32" ? "junction" : "dir");
		return await discoverPlugins([root], { kinds }, context);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}
