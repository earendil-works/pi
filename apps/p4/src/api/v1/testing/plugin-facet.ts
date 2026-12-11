// Another plugin loaded as a plugin in a test (`pluginFacet`, `builtInPlugin`): a test that runs a plugin's facet beside
// others on a host of its own (`kindServer`'s `beside`, a stand-in server) gets each other plugin's facet built and
// evaluated as a Pi builds it, never by importing that plugin's files: a test reaches another plugin only through its
// contracts, as its production code does.

import { mkdtemp, readFile, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { buildFacet, discoverPlugins, evaluateFacet, type Plugin } from "@earendil-works/chord/plugins";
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
 * builds it, with the API modules that kind's process has, to load on a test's host. The plugin is discovered where a
 * Pi's root holds it: a built-in in the built-in root, another in its repository when one lists it (`chord.plugins`:
 * named `<repository>/<plugin>`, its files importing the repository's), else as a repository of its own (named as its
 * folder). Built once per test process and
 * folder (a test process never edits a plugin it loads: a test edits a copy), the same facet for every host. Rejects
 * naming the problem when `dir` is no plugin or its build fails.
 */
export async function pluginFacet(
	dir: string,
	kind: "server" | "worker",
	context: Context,
): Promise<PluginFacet<P4Principal>> {
	const real = await realpath(dir);
	const key = `${kind} ${real}`;
	let built = BUILT.get(key);
	if (built === undefined) {
		built = build(real, kind, context);
		BUILT.set(key, built);
		// A failed build is not kept: the next call builds again.
		built.catch(() => BUILT.delete(key));
	}
	return built;
}

/**
 * The facets built in this test process, by kind and folder. Module-level by design: tests never reload this module,
 * and a test process loads each plugin it runs from the one build.
 */
const BUILT = new Map<string, Promise<PluginFacet<P4Principal>>>();

/** Builds and evaluates the facet of `kind` of the plugin in `real` (see `pluginFacet`). */
async function build(real: string, kind: "server" | "worker", context: Context): Promise<PluginFacet<P4Principal>> {
	const modules = MODULES[kind];
	return discovered(real, context, async (plugin, plugins) => {
		const built = await buildFacet(
			plugin,
			kind,
			{ hostPackages: Object.keys(modules), platform: KINDS[kind].platform, plugins, api: PLUGIN_API },
			context,
		);
		if (built.kind === "failed") throw new Error(`pluginFacet: ${real} failed to build:\n${built.errors.join("\n")}`);
		return { name: plugin.name, facet: evaluateFacet<P4Principal>(built, { hostPackages: modules, plugin }) };
	});
}

/**
 * Runs `withPlugin` with the plugin in `real` as a Pi's root discovers it and the plugins of that discovery (a linked
 * root is removed after): a built-in in the built-in root; any other in a root of its own holding its repository (the
 * nearest folder above listing plugins, `chord.plugins`), or the plugin's folder as a repository of its own when none
 * lists it, as `testServer` links a plugin under test.
 */
async function discovered<T>(
	real: string,
	context: Context,
	withPlugin: (plugin: Plugin, plugins: readonly Plugin[]) => Promise<T>,
): Promise<T> {
	const builtIn = await realpath(PLUGINS);
	if (dirname(real) === builtIn) return foundIn(real, [builtIn], context, withPlugin);
	const root = await mkdtemp(join(tmpdir(), "p4-plugin-facet-"));
	try {
		const repository = (await listingAbove(real)) ?? real;
		await symlink(repository, join(root, basename(repository)), "dir");
		return await foundIn(real, [root], context, withPlugin);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}

/** Discovers `roots`, then runs `withPlugin` with the plugin in `real` there; rejects naming the problem when none is. */
async function foundIn<T>(
	real: string,
	roots: readonly string[],
	context: Context,
	withPlugin: (plugin: Plugin, plugins: readonly Plugin[]) => Promise<T>,
): Promise<T> {
	const { plugins, problems } = await discoverPlugins(roots, { kinds: Object.keys(KINDS) }, context);
	const plugin = plugins.find((each) => each.dir === real);
	if (plugin !== undefined) return withPlugin(plugin, plugins);
	const problem = problems.find(({ path }) => path === real)?.error;
	throw new Error(`pluginFacet: ${real} is no plugin${problem === undefined ? "" : `: ${problem}`}`);
}

/** The nearest folder above `real` whose `package.json` lists plugins (`chord.plugins`), if any. */
async function listingAbove(real: string): Promise<string | undefined> {
	for (let dir = dirname(real); dir !== dirname(dir); dir = dirname(dir)) {
		const text = await readFile(join(dir, "package.json"), "utf8").catch((error: NodeJS.ErrnoException) => {
			if (error.code === "ENOENT") return undefined;
			throw error;
		});
		if (text === undefined) continue;
		let manifest: { chord?: { plugins?: unknown } } | null;
		try {
			// A trust boundary: a repository's own file.
			manifest = JSON.parse(text);
		} catch (error) {
			throw new Error(`pluginFacet: ${dir}/package.json: ${(error as Error).message}`);
		}
		if (manifest?.chord?.plugins !== undefined) return dir;
	}
	return undefined;
}
