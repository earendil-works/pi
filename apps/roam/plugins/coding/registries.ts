// How the coding app's registries compose (target §19, §20); pure, so it is one test.
// Sections, actions and row extensions sort by `order`, ties in plugin order; a section's part, an action's or
// extension's id or a row look's kind two contributions name is reported and the first in plugin order kept.

import type { ComposeContext, KindName, RegistryTable } from "@earendil-works/pi-roam/v1";
import type { CodingRailRow, CodingRailRowExtension, CodingRailSection, RailAction } from "./contract.web.ts";

/** The rail's sections (see the file's head). */
export function composeSections(
	table: RegistryTable<readonly CodingRailSection[]>,
	{ report }: ComposeContext,
): readonly CodingRailSection[] {
	return ordered(table, (section) => section.part, report);
}

/** The rail's menu items on rows of any kind (see the file's head). */
export function composeActions(
	table: RegistryTable<readonly RailAction[]>,
	{ report }: ComposeContext,
): readonly RailAction[] {
	return ordered(table, (action) => action.id, report);
}

/** The row extensions around matching workspace rows in the rail's tree (see the file's head). */
export function composeRowExtensions(
	table: RegistryTable<readonly CodingRailRowExtension[]>,
	{ report }: ComposeContext,
): readonly CodingRailRowExtension[] {
	return ordered(table, (extension) => extension.id, report);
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
 * Every contribution's entries in plugin order, a repeated name (`nameOf`) reported and dropped, then sorted by `order`
 * (a stable sort keeps plugin order among ties).
 */
function ordered<T extends { readonly order: number }>(
	table: RegistryTable<readonly T[]>,
	nameOf: (entry: T) => string,
	report: ComposeContext["report"],
): readonly T[] {
	const byName = new Map<string, { readonly entry: T; readonly plugin: string }>();
	for (const { value, plugin } of table)
		for (const entry of value) {
			const name = nameOf(entry);
			const taken = byName.get(name);
			if (taken === undefined) byName.set(name, { entry, plugin });
			else report({ message: `"${name}" is contributed twice`, plugins: [taken.plugin, plugin] });
		}
	return [...byName.values()].map(({ entry }) => entry).sort((a, b) => a.order - b.order);
}
