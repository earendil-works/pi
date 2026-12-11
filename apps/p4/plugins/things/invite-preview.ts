// The invite sheet's preview in words (target §10, §18): the World answers what a newcomer coming in by the link would
// get on each thing (`Workspace.invitePreview`: the link's rung and the rows of the group it joins, by the same rules
// as their answers once they come in); this names it for the page: per thing the reader's things list shows, its
// kind's ticks the answer holds, lowest rung first ("Plan: Read, Write"). Data only.

import type { ThingId, ThingListRow } from "@earendil-works/p4/v1";
import type { KindView } from "./kinds-view.ts";
import { RUNGS } from "./rungs.ts";

/** One previewed thing: its row and the ticks (with their labels) the newcomer would have on it. */
export type PreviewLine = {
	readonly row: ThingListRow;
	readonly ticks: readonly KindView["ticks"][number][];
};

/**
 * The lines of `previewed` (the World's answer: each thing with the tick names given) for the things of `rows` (the
 * reader's things list, in its order), each tick by its kind's declaration in `kinds`, lowest rung first, the kind's own
 * order between ticks of one rung; a thing the reader's list doesn't show, or whose kind isn't known, left out.
 */
export function previewLines(
	rows: readonly ThingListRow[],
	kinds: Readonly<Record<string, KindView>>,
	previewed: readonly { readonly thing: ThingId; readonly ticks: readonly string[] }[],
): readonly PreviewLine[] {
	const given = new Map(previewed.map(({ thing, ticks }) => [thing, new Set(ticks)]));
	const lines: PreviewLine[] = [];
	for (const row of rows) {
		const names = given.get(row.thing);
		const kind = kinds[row.kind];
		if (names === undefined || kind === undefined) continue;
		const ticks = kind.ticks
			.filter((tick) => names.has(tick.name))
			.sort((a, b) => RUNGS.indexOf(a.atLeast.people.rung) - RUNGS.indexOf(b.atLeast.people.rung));
		if (ticks.length > 0) lines.push({ row, ticks });
	}
	return lines;
}
