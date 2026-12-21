// Another plugin loaded as a plugin in a test (`pluginFacet`, `builtInPlugin`), its facet built as a Pi builds it,
// never by importing that plugin's files: a test reaches another plugin only through its contracts, as production does.

import { realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { buildFacet, type Discovery, discoverPlugins, evaluateFacet, type Plugin } from "@earendil-works/chord/plugins";
import type { PiRoamPrincipal, PluginFacet } from "@earendil-works/pi-roam/v1";
import { KINDS } from "../../../app.ts";
import { PLUGIN_API, PLUGINS } from "../../../install.ts";
import { discoverOneRepository } from "../../../repository-discovery.ts";
import { SERVER_MODULES } from "../../../server.ts";
import { WORKER_MODULES } from "../../../worker.ts";
import { FACET_CACHE } from "./facet-cache.ts";
import { HOST_EXPORTS } from "./host-exports.ts";

/** The API modules each facet kind's process has. */
const MODULES = { server: SERVER_MODULES, worker: WORKER_MODULES } as const;

/** The folder of built-in plugin `name` (`"environments"`, its folder's name), for `pluginFacet` and `testPlugin`. */
export function builtInPlugin(name: string): string {
	return join(PLUGINS, name);
}

/** Where `pluginFacet` discovers a plugin: the root a Pi's plugins root is for it (see `pluginFacet`). */
export type PluginFacetOptions = { readonly root?: string };

/**
 * The facet of `kind` of the plugin in `dir` (a relative one from the working directory), built and evaluated as a Pi
 * builds it, with the API modules that kind's process has, to load on a test's host. The plugin is discovered as a Pi
 * discovers it in the root holding it, named and its imports bounded as there: `root` when the caller names it (as
 * `workerScripts(root)` finds it: a plugin of a repository named `<repository>/<plugin>`, a scoped one
 * `@scope/<repository>/<plugin>`, its files importing the repository's), the built-in plugins' root for a built-in
 * (`builtInPlugin`), else the plugin's folder as a repository of its own (named as its folder). Built once per test
 * process, root and folder (a test process never edits a plugin it loads: a test edits a copy), the same facet for
 * every host. Rejects naming the problem when `dir` is no plugin of its root or its build fails.
 */
export async function pluginFacet(
	dir: string,
	kind: "server" | "worker",
	context: Context,
	options: PluginFacetOptions = {},
): Promise<PluginFacet<PiRoamPrincipal>> {
	return builtFacet(dir, kind, MODULES[kind], context, options);
}

/**
 * The facet of `kind` of the plugin in `dir`, as `pluginFacet` builds it, evaluated with `modules`, the API modules and
 * host packages that kind's process has: a page stand-in's web facets (`/v1/testing/page`) with the page's.
 */
export async function builtFacet(
	dir: string,
	kind: keyof typeof KINDS,
	modules: Readonly<Record<string, unknown>>,
	context: Context,
	options: PluginFacetOptions = {},
): Promise<PluginFacet<PiRoamPrincipal>> {
	const real = await realpath(dir);
	const root = options.root === undefined ? undefined : await realpath(options.root);
	const key = `${kind} ${root ?? ""} ${real}`;
	let built = BUILT.get(key);
	if (built === undefined) {
		built = build(real, root, kind, modules, context);
		BUILT.set(key, built);
		// A failed build is not kept: the next call builds again.
		built.catch(() => BUILT.delete(key));
	}
	return built;
}

/**
 * The facets built in this test process, by kind, root and folder. Module-level by design: tests never reload this
 * module, and a test process loads each plugin it runs from the one build.
 */
const BUILT = new Map<string, Promise<PluginFacet<PiRoamPrincipal>>>();

/**
 * Builds and evaluates the facet of `kind` of the plugin in `real`, found in `root`, with `modules` (see
 * `pluginFacet`).
 */
async function build(
	real: string,
	root: string | undefined,
	kind: keyof typeof KINDS,
	modules: Readonly<Record<string, unknown>>,
	context: Context,
): Promise<PluginFacet<PiRoamPrincipal>> {
	return discovered(real, root, context, async (plugin, plugins) => {
		const options = {
			hostPackages: Object.keys(modules),
			platform: KINDS[kind].platform,
			plugins,
			api: PLUGIN_API,
			hostExports: HOST_EXPORTS,
		};
		const built = await (FACET_CACHE === undefined
			? buildFacet(plugin, kind, options, context)
			: FACET_CACHE.facet(plugin, kind, options, context));
		if (built.kind === "failed") throw new Error(`pluginFacet: ${real} failed to build:\n${built.errors.join("\n")}`);
		return { name: plugin.name, facet: evaluateFacet<PiRoamPrincipal>(built, { hostPackages: modules, plugin }) };
	});
}

/**
 * Runs `withPlugin` with the plugin in `real` as its root discovers it and the plugins of that discovery: `root`, the
 * built-in plugins' root for a built-in, else the plugin's folder as a repository of its own (`discoverOneRepository`),
 * as `testServer` links a plugin under test.
 */
async function discovered<T>(
	real: string,
	root: string | undefined,
	context: Context,
	withPlugin: (plugin: Plugin, plugins: readonly Plugin[]) => Promise<T>,
): Promise<T> {
	const kinds = Object.keys(KINDS);
	if (root !== undefined) return foundIn(real, root, await discoverPlugins([root], { kinds }, context), withPlugin);
	const builtIn = await realpath(PLUGINS);
	if (dirname(real) === builtIn) {
		return foundIn(real, builtIn, await discoverPlugins([builtIn], { kinds }, context), withPlugin);
	}
	return foundIn(real, "a root of its own", await discoverOneRepository(real, kinds, context), withPlugin);
}

/** Runs `withPlugin` with the plugin in `real` of `discovery` (of `root`); rejects naming the problem when none is. */
async function foundIn<T>(
	real: string,
	root: string,
	{ plugins, problems }: Discovery,
	withPlugin: (plugin: Plugin, plugins: readonly Plugin[]) => Promise<T>,
): Promise<T> {
	const plugin = plugins.find((each) => each.dir === real);
	if (plugin !== undefined) return withPlugin(plugin, plugins);
	const problem = problems.find(({ path }) => path === real)?.error;
	throw new Error(`pluginFacet: ${real} is no plugin of ${root}${problem === undefined ? "" : `: ${problem}`}`);
}
