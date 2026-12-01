// An app's registry of the workspace kinds it shows (target §19, §20): an app view names it in its entry's `shows`,
// and its own page facet serves it with `composeAppEntries`. The base reads only each entry's `kind` (the inherited-app
// check and the app route); the app's own entry type extends `AppEntry` with what it draws (the coding app's `Pane`).
// Tokens and data: the base bundle carries this file through `/v1/web`.

import type { ComposeContext, Registry, RegistryTable } from "@earendil-works/p4/v1";

/** What every app's registry entry has: the workspace kind it shows. */
export type AppEntry = { readonly kind: string };

/** An app's registry of the workspace kinds it shows: contributions are arrays, the value is keyed by workspace kind. */
export type AppRegistry<E extends AppEntry> = Registry<readonly E[], ReadonlyMap<string, E>>;

/**
 * What a view's `shows` takes: any app's registry (`AppRegistry<E>` of any `E`), read only for its entries' `kind`.
 */
export type AppShows = Registry<readonly never[], ReadonlyMap<string, AppEntry>>;

/**
 * The one compose every app serves its registry with: Chord's table in its order (plugin name, then contribution),
 * each contribution's entries in turn, the first entry per workspace kind kept; each later one is left out and
 * reported once (Chord's `registry_conflict`).
 */
export function composeAppEntries<E extends AppEntry>(
	table: RegistryTable<readonly E[]>,
	context: ComposeContext,
): ReadonlyMap<string, E> {
	const byKind = new Map<string, E>();
	const firstPlugin = new Map<string, string>();
	for (const { value, plugin } of table) {
		for (const entry of value) {
			const taken = firstPlugin.get(entry.kind);
			if (taken !== undefined) {
				context.report({ message: `"${entry.kind}" is shown twice`, plugins: [taken, plugin] });
				continue;
			}
			byKind.set(entry.kind, entry);
			firstPlugin.set(entry.kind, plugin);
		}
	}
	return byKind;
}
