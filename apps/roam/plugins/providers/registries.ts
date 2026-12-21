// How the providers plugin's registries compose (`ModelProviderTypes` and `ModelDefinitions` on the server,
// `ModelProviderCode` on a session's worker): each contribution's entries by key, the first by plugin name keeping a
// key, a second reported.

import type { ComposeContext, RegistryTable, TableItem } from "@earendil-works/pi-roam/v1";

/**
 * A registry's value: every contribution's entries by key (`keyOf`), in table order (by plugin name); a key taken
 * already, by another plugin or the same contribution, is reported naming both, and the first keeps it.
 */
export function firstByKey<T, K extends string>(
	keyOf: (entry: T) => K,
): (table: RegistryTable<readonly T[]>, context: ComposeContext) => ReadonlyMap<K, TableItem<T>> {
	return (table, { report }) => {
		const byKey = new Map<K, TableItem<T>>();
		for (const { value, plugin } of table) {
			for (const entry of value) {
				const key = keyOf(entry);
				const taken = byKey.get(key);
				if (taken !== undefined) {
					report({ message: `"${key}" is contributed twice`, plugins: [taken.plugin, plugin] });
					continue;
				}
				byKey.set(key, { value: entry, plugin });
			}
		}
		return byKey;
	};
}
