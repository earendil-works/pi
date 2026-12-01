// The facet's setup-scoped collector (target §19, things-decisions 171): Chord takes one contribution per registry and
// facet, and the things layer's helpers (`thingPage`, `workspacePage`, `thingHarness`) may be called several times in
// one setup, so each call adds its
// entries to the facet's one contribution, an array, made at the first call; the registries compose those arrays by
// key, a duplicate reported whether it came from another plugin or the same setup.

import type { ComposeContext, FacetSelf, Registry, RegistryTable, TableItem } from "@earendil-works/p4/v1";

/** Each setup's arrays, by registry name: the one value it contributed to each. */
const collected = new WeakMap<FacetSelf, Map<string, unknown[]>>();

/**
 * Adds `entries` to the setup's contribution to `registry`, contributing it at the first call. Chord reads a setup's
 * contributions once the setup returned, so every call of the setup is in the array before it is read.
 */
export function collect<T>(self: FacetSelf, registry: Registry<readonly T[], unknown>, entries: readonly T[]): void {
	let byRegistry = collected.get(self);
	if (byRegistry === undefined) {
		byRegistry = new Map();
		collected.set(self, byRegistry);
	}
	const contributed = byRegistry.get(registry.name);
	if (contributed !== undefined) {
		contributed.push(...entries);
		return;
	}
	const value: T[] = [...entries];
	byRegistry.set(registry.name, value);
	self.contribute(registry, value);
}

/**
 * A collected registry's value: every contribution's entries by key (`keyOf`). A key taken already, by another plugin's
 * contribution or by an earlier call in the same setup, is reported naming both plugins, and the first (by plugin name)
 * keeps it. Chord's `keyedEntries` reads a contribution as a record, which would keep one setup's second entry of a key
 * silently; the collector's arrays are read entry by entry instead.
 */
export function collectedByKey<T>(
	table: RegistryTable<readonly T[]>,
	keyOf: (entry: T) => string,
	report: ComposeContext["report"],
): ReadonlyMap<string, TableItem<T>> {
	const byKey = new Map<string, TableItem<T>>();
	for (const { value, plugin, type } of table) {
		for (const entry of value) {
			const key = keyOf(entry);
			const taken = byKey.get(key);
			if (taken !== undefined) {
				report({ message: `"${key}" is contributed twice`, plugins: [taken.plugin, plugin] });
				continue;
			}
			byKey.set(key, type === undefined ? { value: entry, plugin } : { value: entry, plugin, type });
		}
	}
	return byKey;
}

/**
 * A collected registry's value where each plugin keeps its own entry per key: every contribution's entries by key
 * (`keyOf`), one per plugin, in plugin order. A plugin's second entry of a key, from the same setup, is reported and its
 * first kept.
 */
export function collectedByPlugin<T>(
	table: RegistryTable<readonly T[]>,
	keyOf: (entry: T) => string,
	report: ComposeContext["report"],
): ReadonlyMap<string, readonly TableItem<T>[]> {
	const byKey = new Map<string, TableItem<T>[]>();
	for (const { value, plugin, type } of table) {
		for (const entry of value) {
			const key = keyOf(entry);
			const entries = byKey.get(key) ?? [];
			if (entries.some((item) => item.plugin === plugin)) {
				report({ message: `"${key}" is contributed twice`, plugins: [plugin, plugin] });
				continue;
			}
			entries.push(type === undefined ? { value: entry, plugin } : { value: entry, plugin, type });
			byKey.set(key, entries);
		}
	}
	for (const entries of byKey.values())
		entries.sort((a, b) => (a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : 0));
	return byKey;
}
