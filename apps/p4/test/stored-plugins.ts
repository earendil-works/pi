// Plugins of a stored data test, built as a Pi builds them: a root of the test's own holding each plugin's files, its
// server and worker scripts built (Chord's `buildFacet`, p4's API) for `declaredBy` to read.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { type BuiltScript, buildFacet, discoverPlugins, type Plugin } from "@earendil-works/chord/plugins";
import { KINDS } from "../src/app.ts";
import { PLUGIN_API } from "../src/install.ts";
import { STORING_KINDS, STORING_MODULES, type StoringKind } from "../src/stored-declarations.ts";

/** A root of plugin folders (`files` by path in it, `<plugin>/<file>`), removed by `close`. */
export async function pluginRoot(
	files: Readonly<Record<string, string>>,
): Promise<{ root: string; close(): Promise<void> }> {
	const root = await mkdtemp(join(tmpdir(), "p4-stored-"));
	await writeFiles(root, files);
	return { root, close: () => rm(root, { recursive: true, force: true }) };
}

/** Writes `files` (by path) under `root`. */
export async function writeFiles(root: string, files: Readonly<Record<string, string>>): Promise<void> {
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(root, path)), { recursive: true });
		await writeFile(join(root, path), text);
	}
}

/** A built storing script, with its plugin and kind: what `declaredBy` reads. */
export type BuiltStoring = { readonly plugin: Plugin; readonly script: BuiltScript; readonly kind: StoringKind };

/** The server and worker scripts of every plugin in `root`, built now. */
export async function builtIn(root: string, context: Context): Promise<BuiltStoring[]> {
	const { plugins } = await discoverPlugins([root], { kinds: Object.keys(KINDS) }, context);
	const built: BuiltStoring[] = [];
	for (const plugin of plugins) {
		for (const kind of STORING_KINDS) {
			if (plugin.facets[kind] === undefined) continue;
			const options = {
				hostPackages: Object.keys(STORING_MODULES[kind]),
				platform: KINDS[kind].platform,
				plugins,
				api: PLUGIN_API,
			};
			const script = await buildFacet(plugin, kind, options, context);
			if (script.kind === "failed") throw new Error(script.errors.join("\n"));
			built.push({ plugin, script, kind });
		}
	}
	return built;
}
