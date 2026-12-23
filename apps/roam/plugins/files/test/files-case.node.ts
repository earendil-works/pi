// The files a component test finds on This device, in the case's own home folder: written before or while its page shows
// them, as anything on the machine does.

import { chmod, mkdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";

/** What stands at a path: a file and its text, a folder, or a link to another path below the home folder. */
export type Node =
	| { readonly kind: "file"; readonly text: string }
	| { readonly kind: "folder" }
	| { readonly kind: "link"; readonly to: string };

/** Writes `nodes` below This device's home, by their paths there, with the folders above them; the home folder. */
export async function machineTree(nodes: Readonly<Record<string, Node>>): Promise<string> {
	const home = await realpath(caseServer().home);
	for (const [path, node] of Object.entries(nodes)) {
		const at = join(home, path);
		await mkdir(node.kind === "folder" ? at : dirname(at), { recursive: true });
		if (node.kind === "file") await writeFile(at, node.text);
		if (node.kind === "link") await symlink(join(home, node.to), at);
	}
	return home;
}

/** Makes folder `path` of the home folder unreadable (`locked`), or readable again. */
export async function lock(path: string, locked: boolean): Promise<void> {
	await chmod(join(await realpath(caseServer().home), path), locked ? 0o000 : 0o755);
}

/** Takes `path` of the home folder away. */
export async function remove(path: string): Promise<void> {
	await rm(join(await realpath(caseServer().home), path), { recursive: true });
}
