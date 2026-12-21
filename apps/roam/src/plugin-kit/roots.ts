// Where `pi-roam plugin new` never writes: every plugin root a Pi of this machine has or would have
// (writing-plugins.md, step 9). A folder inside one is a plugin of that root, so a source on top of it would load it
// twice. The roots are the configured ones, not the active ones: a root that isn't made yet, a Pi that isn't running
// and owner roots the device policy turned off (`ownFolder: false`) are avoided alike.

import { realpath } from "node:fs/promises";
import type { Context } from "@earendil-works/chord/context";
import { appendedPath, lastName, parentPath } from "@earendil-works/pi-roam/v1";
import { type PiDirs, pis, sourceDirs } from "../files.ts";
import { PLUGINS } from "../install.ts";
import type { PluginPolicy } from "../plugin-policy.ts";

/**
 * The plugin roots a new plugin's folder must lie outside, each as real as the disk spells it (a root not made yet:
 * its nearest existing folder's real path and the names below it): the shipped root, the device policy's folders, and,
 * for the selected Pi `selected` and every other Pi `pis()` finds, its owner roots and its sources root.
 */
export async function pluginRootsToAvoid(
	selected: PiDirs,
	policy: PluginPolicy,
	context: Context,
): Promise<readonly string[]> {
	const others = await pis();
	const paths = [
		PLUGINS,
		...policy.sources.specs.flatMap(({ spec }) => (spec.kind === "dir" ? [spec.path] : [])),
		...[selected, ...others.map(({ dirs }) => dirs)].flatMap((dirs) => [
			...dirs.plugins,
			sourceDirs(dirs.data).sources,
		]),
	];
	const real: string[] = [];
	for (const path of new Set(paths)) {
		context.abortSignal?.throwIfAborted();
		real.push(await spelled(path));
	}
	return [...new Set(real)];
}

/** `path` as the disk spells it: its real path, else its nearest existing ancestor's with the names below it. */
async function spelled(path: string): Promise<string> {
	const names: string[] = [];
	for (let at = path; ; ) {
		const real = await realpath(at).catch(() => undefined);
		if (real !== undefined) return names.reduceRight((folder, name) => appendedPath(folder, name)!, real);
		const parent = parentPath(at);
		// A root that doesn't exist up to its system's root: kept as given.
		if (parent === undefined || parent === at) return path;
		names.push(lastName(at));
		at = parent;
	}
}
