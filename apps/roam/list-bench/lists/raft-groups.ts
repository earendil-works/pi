// Keep a row under the same parents as older pages arrive and the live answer grows.
// Sheets are paint units; bundles keep WebKit's search for unlayered children short.

import type { AnyRow } from "../../plugins/transcript/rows.ts";
import type { BlockRow } from "../blocks.tsx";

type Group<T> = { readonly id: number; readonly items: T[] };
type Index<K> = { readonly of: Map<K, number>; readonly next: number };
export type Batches = {
	readonly sheets: Index<string>;
	readonly pages: Index<number>;
	readonly bundles: readonly Group<Group<number>>[];
};

/** Build paint units out of the rows since the cut. The top edge stays on its own. */
export function groupRows(rows: readonly { readonly key: string }[], start: number, before?: Batches): Batches {
	const indices = Array.from({ length: Math.max(0, rows.length - start) }, (_, i) => i + start);
	// The bench always supplies these rows. Large code blocks and the live end
	// stand alone. No guessed size is used in laying out a row or scrolling.
	const actual = rows as readonly (AnyRow | BlockRow)[];
	const sheets = group(
		indices,
		before?.sheets,
		7,
		(i) => rows[i]!.key,
		(i) => {
			const row = actual[i]!;
			return row.kind === "block" && (row.open || row.text.length > 720);
		},
		// An answer that stays one element holds its sheets: none reaches past its edge.
		(a, b) => answerOf(actual[a]!) !== answerOf(actual[b]!) || footOf(actual[a]!) !== footOf(actual[b]!),
	);
	const pages = group(
		sheets.groups,
		before?.pages,
		96,
		(sheet) => sheet.id,
		() => false,
		() => false,
		// Nor does a bundle end within one.
		(a, b) => {
			const answer = answerOf(actual[a.items[0]!]!);
			return answer !== undefined && answer === answerOf(actual[b.items[0]!]!);
		},
	);
	return { sheets: sheets.index, pages: pages.index, bundles: pages.groups };
}

/** The answer whose one element a block lies in (`?answerRows=inside`). */
export function answerOf(row: AnyRow | BlockRow): string | undefined {
	return row.kind === "block" ? row.inside?.key : undefined;
}

/** Whether it is that answer's foot, which lies beside its blocks. */
export function footOf(row: AnyRow | BlockRow): boolean {
	return row.kind === "block" && row.inside !== undefined && row.foot !== undefined;
}

function group<T, K>(
	items: readonly T[],
	before: Index<K> | undefined,
	limit: number,
	key: (item: T) => K,
	alone: (item: T) => boolean,
	apart: (before: T, item: T) => boolean,
	together: (before: T, item: T) => boolean = () => false,
) {
	const groups: Group<T>[] = [];
	const of = new Map<K, number>();
	let next = before?.next ?? 0;
	const known = items.map((item) => before?.of.get(key(item)));
	const last = new Map<number, number>();
	for (let i = 0; i < known.length; i++) {
		const id = known[i];
		if (id !== undefined) last.set(id, i);
	}
	// Fill the first old group from above too. Stocking an earlier page two
	// rows at a time must not give every pair its own bundle.
	const first = known.findIndex((id) => id !== undefined);
	if (first > 0) {
		const id = known[first]!;
		let room = limit - (last.get(id)! - first + 1);
		if (!alone(items[first]!)) {
			for (let i = first - 1; i >= 0 && room > 0 && !alone(items[i]!) && !apart(items[i]!, items[i + 1]!); i--, room--) known[i] = id;
		}
	}
	let current: Group<T> | undefined;
	let closed = false;
	for (let i = 0; i < items.length; i++) {
		const item = items[i]!;
		const id = known[i];
		const single = alone(item);
		// If a gap filled inside a group, keep its old rows together even
		// above the limit. The observer splits oversized sheets into row layers.
		const before = i > 0 ? items[i - 1]! : undefined;
		if (
			!current ||
			(before !== undefined && apart(before, item)) ||
			(before === undefined || !together(before, item)) && (id !== undefined
				? id !== current.id
				: (closed || single || current.items.length >= limit) && (last.get(current.id) ?? -1) < i)
		) {
			current = { id: id ?? next++, items: [] };
			groups.push(current);
		}
		current.items.push(item);
		of.set(key(item), current.id);
		closed = single;
	}
	return { groups, index: { of, next } };
}
