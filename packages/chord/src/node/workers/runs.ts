// What a worker runs compared with a rollout's set: a starting worker by its start message's set (decided without
// waiting for `ready`, which nothing bounds once it connected), a ready one by what it said it runs
// (`PluginRuntime.runs`). An app's worker runner decides its rollouts with these.

import type { LoadedScript } from "../../surfaces/loaded.ts";
import type { BuiltFacet } from "../plugins/build.ts";
import type { PluginScript } from "../plugins/runtime.ts";

/**
 * What a worker runs (`PluginRuntime.runs`): each loaded plugin's name and its script's digest with the plugin
 * directory its evaluation bound. A `Map` crosses the IPC channel as it is (V8 serialization).
 */
export type Runs = ReadonlyMap<string, LoadedScript>;

/**
 * A start message's set as a decision reads it: each script's digest and plugin directory by plugin and each failed
 * build (by identity), never the builds' sources, so a worker keeps no plugin code for its decisions.
 */
export type StartSet = { readonly scripts: Runs; readonly failed: ReadonlySet<FailedBuild> };

/** A plugin's build that failed (no digest: compared by identity). */
type FailedBuild = Extract<BuiltFacet, { readonly kind: "failed" }>;

/** The decision's view of a worker started with `scripts`. */
export function startSetOf(scripts: readonly PluginScript[]): StartSet {
	const started = new Map<string, LoadedScript>();
	const failed = new Set<FailedBuild>();
	for (const { plugin, built } of scripts) {
		if (built.kind === "script") started.set(plugin.name, { digest: built.digest, dir: plugin.dir });
		else failed.add(built);
	}
	return { scripts: started, failed };
}

/**
 * Whether a worker started with `start` was started with exactly `scripts`: the same plugins, each script at its
 * digest from its plugin directory, each failed build the same build (an unchanged plugin keeps its build in the
 * plugins component's set; a new failing build is a change).
 */
export function sameStart(start: StartSet, scripts: readonly PluginScript[]): boolean {
	return (
		start.scripts.size + start.failed.size === scripts.length &&
		scripts.every((script) =>
			script.built.kind === "script" ? runsScript(start.scripts, script) : start.failed.has(script.built),
		)
	);
}

/**
 * Whether a worker that says it runs `runs` runs exactly `scripts`: the same plugins, each at its script's digest from
 * its plugin directory. A plugin whose build failed is never run: its set ships every time (a fixed build ships at
 * once).
 */
export function runsAll(runs: Runs, scripts: readonly PluginScript[]): boolean {
	return runs.size === scripts.length && scripts.every((script) => runsScript(runs, script));
}

/**
 * Whether `runs` holds `script`'s build: its digest, evaluated for its plugin's directory (the same script shipped
 * from another root binds another `pluginFile`).
 */
function runsScript(runs: Runs, { plugin, built }: PluginScript): boolean {
	const ran = runs.get(plugin.name);
	return built.kind === "script" && ran?.digest === built.digest && ran.dir === plugin.dir;
}
