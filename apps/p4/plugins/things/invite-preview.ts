// The invite sheet's preview (target §10, §18): what a newcomer whose only row is the link's would see, per thing, as
// the ticks their rung gives there for a person, read from each kind's rung table built on the page from
// `ThingKindsView`'s ticks (`rung-table.ts`, data only: no server list). A link to the workspace gives its rung on the
// things living here and, by rule (c) with no row of theirs where a thing from above lives, at most Participant on
// those (target §11, "A thing from above"); a link to one thing gives its rung on that thing alone. Hidden rows (a Hide
// holder's) apply to nobody, so they are left out, as are things whose kind gives a person nothing at that rung.

import { participant, type Rung, type ThingId, type ThingListRow } from "@earendil-works/p4/v1";
import type { KindView } from "./kinds-view.ts";
import { type RungTable, rungTableOf, ticksAt } from "./rung-table.ts";
import { RUNGS, reaches } from "./rungs.ts";

/** One previewed thing: its row and the ticks (with their labels) the newcomer would have on it. */
export type PreviewLine = {
	readonly row: ThingListRow;
	readonly ticks: readonly KindView["ticks"][number][];
};

/**
 * What a newcomer given `rung` by a link to the workspace (`target` undefined) or to thing `target` sees of `rows` (the
 * workspace's things list), with `tables` the kinds' tables (`previewTables`); in the rows' order.
 */
export function invitePreview(
	rows: readonly ThingListRow[],
	kinds: Readonly<Record<string, KindView>>,
	tables: PreviewTables,
	rung: Rung,
	target: ThingId | undefined,
): readonly PreviewLine[] {
	const lines: PreviewLine[] = [];
	for (const row of rows) {
		if (row.hidden || (target !== undefined && row.thing !== target)) continue;
		const kind = kinds[row.kind];
		if (kind === undefined) continue;
		// A thing from above reached through a place below its own: at most Participant (no row where it lives).
		const at = target !== undefined || row.from === null || !reaches(rung, participant) ? rung : participant;
		const given = ticksAt(tables.of(kind), at, "people");
		// Lowest rung first ("Read, Edit"), the kind's own order between ticks of one rung.
		const ticks = kind.ticks
			.filter((tick) => given.has(tick.name))
			.sort((a, b) => RUNGS.indexOf(a.atLeast.people.rung) - RUNGS.indexOf(b.atLeast.people.rung));
		if (ticks.length > 0) lines.push({ row, ticks });
	}
	return lines;
}

/** The kinds' rung tables, each built once per kind's data (a new `KindView` value when its kind changes). */
export type PreviewTables = { of(kind: KindView): RungTable };

/** A table per kind's data, kept while that data is (the kinds view's record keeps unchanged kinds' values). */
export function previewTables(): PreviewTables {
	const tables = new WeakMap<KindView, RungTable>();
	return {
		of(kind) {
			const known = tables.get(kind);
			if (known !== undefined) return known;
			const table = rungTableOf(kind.ticks, kind.name);
			tables.set(kind, table);
			return table;
		},
	};
}
