// Another plugin loaded as a plugin in a test (`pluginFacet`, `builtInPlugin`): a test that runs a plugin's facet beside
// others on a host of its own (`kindServer`'s `beside`, a stand-in server) gets each other plugin's facet built and
// evaluated as a Pi builds it, never by importing that plugin's files: a test reaches another plugin only through its
// contracts, as its production code does.

import { mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { buildFacet, discoverPlugins, evaluateFacet } from "@earendil-works/chord/plugins";
import type { P4Principal, PluginFacet } from "@earendil-works/p4/v1";
import { KINDS } from "../../../app.ts";
import { PLUGIN_API, PLUGINS } from "../../../install.ts";
import { SERVER_MODULES } from "../../../server.ts";
import { WORKER_MODULES } from "../../../worker.ts";

/** The API modules each facet kind's process has. */
const MODULES = { server: SERVER_MODULES, worker: WORKER_MODULES } as const;

/** The folder of built-in plugin `name` (`"environments"`, its folder's name): what `pluginFacet` and `testPlugin` take. */
export function builtInPlugin(name: string): string {
	return join(PLUGINS, name);
}

/**
 * The facet of `kind` of the plugin in `dir` (a relative one from the working directory), built and evaluated as a Pi
 * builds it, with the API modules that kind's process has, named as a Pi names it (its folder's name), to load on a
 * test's host. Rejects naming the problem when `dir` holds no one plugin or its build fails.
 */
export async function pluginFacet(
	dir: string,
	kind: "server" | "worker",
	context: Context,
): Promise<PluginFacet<P4Principal>> {
	const real = await realpath(dir);
	// A root of its own, the plugin's folder linked into it as a repository: discovered as `testServer` discovers it.
	const root = await mkdtemp(join(tmpdir(), "p4-plugin-facet-"));
	try {
		await symlink(real, join(root, basename(real)), "dir");
		const { plugins, problems } = await discoverPlugins([root], { kinds: Object.keys(KINDS) }, context);
		if (plugins.length !== 1) {
			const why = problems.map(({ path, error }) => `${path}: ${error}`).join("; ");
			throw new Error(`pluginFacet: ${dir} holds ${plugins.length} plugins${why === "" ? "" : `: ${why}`}`);
		}
		const plugin = plugins[0]!;
		const modules = MODULES[kind];
		const built = await buildFacet(
			plugin,
			kind,
			{ hostPackages: Object.keys(modules), platform: KINDS[kind].platform, plugins, api: PLUGIN_API },
			context,
		);
		if (built.kind === "failed") throw new Error(`pluginFacet: ${dir} failed to build:\n${built.errors.join("\n")}`);
		return { name: plugin.name, facet: evaluateFacet<P4Principal>(built, { hostPackages: modules, plugin }) };
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}
