// The rule of the page's `Components` registry (target §18, "A component's token is a component"): per token, the
// first entry contributed with `replaces` in plugin order, else the first plain one. One override beside the plain
// entries reports nothing; a second override of a token is reported, the first kept, as a second plain entry is. So a
// plugin swaps a built-in's component by declaring it (`componentOf(token, component, { replaces: true })`), whatever
// its place in plugin order, and a report means two plugins collide by accident.

import { type ComposeContext, keyedEntries, type RegistryTable, type TableItem } from "@earendil-works/p4/v1";
import type { ComponentEntry } from "@earendil-works/p4/v1/web/kit";

/** `Components`' value: each token's implementation by its name, by the rule of the file's head. */
export function composedComponents(
	table: RegistryTable<readonly ComponentEntry[]>,
	report: ComposeContext["report"],
): ReadonlyMap<string, TableItem<ComponentEntry>> {
	const plain = keyedEntries(table, (entries) => byToken(entries.filter((entry) => entry.replaces !== true)), report);
	const replacing = keyedEntries(
		table,
		(entries) => byToken(entries.filter((entry) => entry.replaces === true)),
		report,
	);
	// The overrides laid over the plain entries: an override wins its token, with no report.
	return new Map([...plain, ...replacing]);
}

/** `entries` by their token's name (one contribution naming a token twice keeps its last, as `keyedEntries`' users do). */
function byToken(entries: readonly ComponentEntry[]): Readonly<Record<string, ComponentEntry>> {
	return Object.fromEntries(entries.map((entry) => [entry.token.name, entry]));
}
