// What a worker runs compared with a rollout's set: a starting worker by its start message's set (D144: decided
// without waiting for `ready`), a ready one by what it said it runs (`PluginRuntime.runs`). The workers component's
// rollouts decide with these, and so does an app's own runner (ERNDL-1309).

import type { BuiltFacet } from "../plugins/build.ts";
import type { PluginScript } from "../plugins/runtime.ts";
import type { Runs } from "./control.ts";

/**
 * A start message's set as a decision reads it: each script's digest by plugin and each failed build (by identity),
 * never the builds' sources, so a worker keeps no plugin code for its decisions.
 */
export type StartSet = { readonly digests: Runs; readonly failed: ReadonlySet<FailedBuild> };

/** A plugin's build that failed (no digest: compared by identity). */
type FailedBuild = Extract<BuiltFacet, { readonly kind: "failed" }>;

/** The decision's view of a worker started with `scripts`. */
export function startSetOf(scripts: readonly PluginScript[]): StartSet {
	const digests = new Map<string, string>();
	const failed = new Set<FailedBuild>();
	for (const { plugin, built } of scripts) {
		if (built.kind === "script") digests.set(plugin.name, built.digest);
		else failed.add(built);
	}
	return { digests, failed };
}

/**
 * Whether a worker started with `start` was started with exactly `scripts`: the same plugins, each script at its
 * digest, each failed build the same build (an unchanged plugin keeps its build in the plugins component's set; a new
 * failing build is a change).
 */
export function sameStart({ digests, failed }: StartSet, scripts: readonly PluginScript[]): boolean {
	return (
		digests.size + failed.size === scripts.length &&
		scripts.every(({ plugin, built }) =>
			built.kind === "script" ? digests.get(plugin.name) === built.digest : failed.has(built),
		)
	);
}

/**
 * Whether a worker that says it runs `runs` runs exactly `scripts`: the same plugins, each at its script's digest. A
 * plugin whose build failed is never run: its set ships every time (a fixed build ships at once).
 */
export function runsAll(runs: Runs, scripts: readonly PluginScript[]): boolean {
	return (
		runs.size === scripts.length &&
		scripts.every(({ plugin, built }) => built.kind === "script" && runs.get(plugin.name) === built.digest)
	);
}
