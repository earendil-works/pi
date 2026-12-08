// How the coding app's registries compose (target §19, §20): each facet contributes one array; Chord's table is in
// plugin order (by `PluginPath`). Rail sections, menu actions and settings sections become one array sorted by `order`,
// ties in plugin order, an id two contributions name reported and the first kept; row looks become a map by kind, the
// first in plugin order winning a kind and a second reported. Pure, so it is one test.

import type { ComposeContext, KindName, RegistryTable } from "@earendil-works/p4/v1";
import type { CodingRailRow, CodingRailSection, CodingSettingsSection, RailAction } from "./contract.web.ts";

/** The rail's sections (see the file's head). */
export function composeSections(
	table: RegistryTable<readonly CodingRailSection[]>,
	{ report }: ComposeContext,
): readonly CodingRailSection[] {
	return orderedById(table, report);
}

/** The rail's menu items on rows of any kind (see the file's head). */
export function composeActions(
	table: RegistryTable<readonly RailAction[]>,
	{ report }: ComposeContext,
): readonly RailAction[] {
	return orderedById(table, report);
}

/** The settings sheet's sections (see the file's head). */
export function composeSettings(
	table: RegistryTable<readonly CodingSettingsSection[]>,
	{ report }: ComposeContext,
): readonly CodingSettingsSection[] {
	return orderedById(table, report);
}

/** The row looks by kind (see the file's head). */
export function composeRows(
	table: RegistryTable<readonly CodingRailRow[]>,
	{ report }: ComposeContext,
): ReadonlyMap<KindName, CodingRailRow> {
	const byKind = new Map<KindName, { readonly row: CodingRailRow; readonly plugin: string }>();
	for (const { value, plugin } of table)
		for (const row of value) {
			const taken = byKind.get(row.kind);
			if (taken === undefined) byKind.set(row.kind, { row, plugin });
			else report({ message: `rail rows of "${row.kind}" are contributed twice`, plugins: [taken.plugin, plugin] });
		}
	return new Map([...byKind].map(([kind, { row }]) => [kind, row]));
}

/**
 * Every contribution's entries in plugin order, a repeated id reported and dropped, then sorted by `order` (a stable
 * sort keeps plugin order among ties).
 */
function orderedById<T extends { readonly id: string; readonly order: number }>(
	table: RegistryTable<readonly T[]>,
	report: ComposeContext["report"],
): readonly T[] {
	const byId = new Map<string, { readonly entry: T; readonly plugin: string }>();
	for (const { value, plugin } of table)
		for (const entry of value) {
			const taken = byId.get(entry.id);
			if (taken === undefined) byId.set(entry.id, { entry, plugin });
			else report({ message: `"${entry.id}" is contributed twice`, plugins: [taken.plugin, plugin] });
		}
	return [...byId.values()].map(({ entry }) => entry).sort((a, b) => a.order - b.order);
}
