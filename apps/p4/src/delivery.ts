// What a rollout delivered, per plugin and facet kind (target §21, "Plugins"): the one reading of a rollout's outcome
// that the applied identity (`applied-plugins.ts`) and the switches' debts both take, computed once per rollout.
//
// A plugin's change reaches a kind when the step shipping that kind ran, its build there is a script, and every host of
// the step reloaded without it failing there, or stopped (a stopped host takes the current set at its next start). A
// step with no hosts delivers a script build (the next host starts with it) and never a failed one. A step with a
// failed host, or one the rollout never reached, delivers nothing for its kinds: their hosts keep the old code. Each
// step is read from what it shipped itself: Chord leaves out of a later step a build a newer one superseded, and such a
// plugin keeps its facet (it isn't removed: `ship` removes a kind only from a plugin declaring no facet of it).

import type { AppliedChanges, Built, Plugin, RolloutHost } from "@earendil-works/chord/plugins";
import type { PluginPath } from "@earendil-works/p4/v1";

/** What a rollout delivered, per Chord name and facet kind. */
export type Delivery = {
	/** How `plugin`'s facet of `kind` was shipped: a script, a failure, or not at all (no change, or no such facet). */
	built(plugin: PluginPath, kind: string): "script" | "failed" | undefined;
	/** Whether `plugin`'s new facet of `kind` reached every host of that kind. */
	delivered(plugin: PluginPath, kind: string): boolean;
	/** Per kind, the plugins whose new facet of it reached every host, as Chord records them (their folders). */
	readonly reached: ReadonlyMap<string, readonly Plugin[]>;
	/**
	 * Per kind, the plugins whose facet of it is gone where the step reached every host: plugins removed, and shipped
	 * ones that declare no facet of the kind any more.
	 */
	readonly removed: ReadonlyMap<string, readonly PluginPath[]>;
};

/**
 * What `result` delivered, each step read from what it shipped (`shipped`, by step name), its facet kinds by step name
 * (`kinds`): see the file's head.
 */
export function deliveryOf(
	result: AppliedChanges,
	shipped: ReadonlyMap<string, Built>,
	kinds: ReadonlyMap<string, readonly string[]>,
): Delivery {
	const builds = new Map<string, "script" | "failed">();
	const reached = new Map<string, Plugin[]>();
	const delivered = new Set<string>();
	const removed = new Map<string, PluginPath[]>();
	for (const step of result.steps) {
		const built = shipped.get(step.name);
		if (built === undefined) continue;
		const stepKinds = kinds.get(step.name) ?? [];
		for (const facet of built.facets)
			if (stepKinds.includes(facet.facet)) builds.set(keyOf(facet.plugin as PluginPath, facet.facet), facet.kind);
		// The plugins failing on a host of a step whose hosts all reloaded or stopped; none reached when a host failed.
		const failing = failingOn(step.hosts);
		if (failing === undefined) continue;
		for (const kind of stepKinds) {
			// Chord names the plugins it shipped and removed: a plugin's Chord name enters p4 here.
			const plugins = Object.entries(built.plugins) as [PluginPath, Plugin][];
			const gone = [
				...(built.removed as readonly PluginPath[]),
				...plugins.filter(([, plugin]) => plugin.facets[kind] === undefined).map(([name]) => name),
			];
			if (gone.length > 0) removed.set(kind, gone);
			const arrived = plugins.filter(([name]) => builds.get(keyOf(name, kind)) === "script" && !failing.has(name));
			for (const [name] of arrived) delivered.add(keyOf(name, kind));
			if (arrived.length > 0)
				reached.set(
					kind,
					arrived.map(([, plugin]) => plugin),
				);
		}
	}
	return {
		built: (plugin, kind) => builds.get(keyOf(plugin, kind)),
		delivered: (plugin, kind) => delivered.has(keyOf(plugin, kind)),
		reached,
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
