// What a rollout delivered, per plugin and facet kind (target §21, "Plugins"): the one reading of a rollout's outcome
// that the applied identity (`applied-plugins.ts`) and the switches' debts both take, computed once per rollout.
//
// A plugin's change reaches a kind when the step shipping that kind ran, its build there is a script, and every host of
// the step reloaded without it failing there, or stopped (a stopped host takes the current set at its next start). A
// step with no hosts delivers a script build (the next host starts with it) and never a failed one. A step with a
// failed host, or one the rollout never reached, delivers nothing for its kinds: their hosts keep the old code.

import type { AppliedChanges, Built, RolloutHost } from "@earendil-works/chord/plugins";
import type { PluginPath } from "@earendil-works/p4/v1";

/** What a rollout delivered, per Chord name and facet kind. */
export type Delivery = {
	/** How `plugin`'s facet of `kind` was built: a script, a failure, or not built (no change, or no such facet). */
	built(plugin: PluginPath, kind: string): "script" | "failed" | undefined;
	/** Whether `plugin`'s new facet of `kind` reached every host of that kind. */
	delivered(plugin: PluginPath, kind: string): boolean;
	/**
	 * Per kind, the plugins whose facet of it is gone where the step reached every host: plugins removed, and built ones
	 * that no longer have a facet of the kind.
	 */
	readonly removed: ReadonlyMap<string, readonly PluginPath[]>;
};

/**
 * What `result` delivered of `built` (what the rollout shipped), its steps' facet kinds by step name (`kinds`): see the
 * file's head.
 */
export function deliveryOf(
	result: AppliedChanges,
	built: Built,
	kinds: ReadonlyMap<string, readonly string[]>,
): Delivery {
	const builds = new Map<string, "script" | "failed">();
	for (const facet of built.facets) builds.set(keyOf(facet.plugin as PluginPath, facet.facet), facet.kind);
	// Per kind whose step ran with no failed host: the plugins that failed on one of its hosts.
	const reached = new Map<string, ReadonlySet<string>>();
	for (const step of result.steps) {
		const failing = failingOn(step.hosts);
		if (failing === undefined) continue;
		for (const kind of kinds.get(step.name) ?? []) reached.set(kind, failing);
	}
	const removed = new Map<string, PluginPath[]>();
	for (const kind of reached.keys()) {
		const gone = [
			// Chord names the plugins it removed and built: a plugin's Chord name enters p4 here.
			...(built.removed as readonly PluginPath[]),
			...(Object.keys(built.plugins) as PluginPath[]).filter((plugin) => !builds.has(keyOf(plugin, kind))),
		];
		if (gone.length > 0) removed.set(kind, gone);
	}
	return {
		built: (plugin, kind) => builds.get(keyOf(plugin, kind)),
		delivered: (plugin, kind) =>
			builds.get(keyOf(plugin, kind)) === "script" && reached.get(kind)?.has(plugin) === false,
		removed,
	};
}

/** A plugin's facet of a kind as one key. */
function keyOf(plugin: PluginPath, kind: string): string {
	return `${plugin}\0${kind}`;
}

/**
 * The plugins failing on some host of a step whose hosts all reloaded or stopped (none of them: a step with no hosts);
 * `undefined` when a host failed: the step delivered nothing.
 */
function failingOn(hosts: readonly RolloutHost[]): ReadonlySet<string> | undefined {
	const failing = new Set<string>();
	for (const host of hosts) {
		if (host.kind === "failed") return undefined;
		if (host.kind === "reloaded") for (const { plugin } of host.report.failed) failing.add(plugin);
	}
	return failing;
}
