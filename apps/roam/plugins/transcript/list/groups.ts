// The list's rows in groups of a few, where it doesn't count on scroll anchoring (Safari; `plain-list.tsx`): each a box
// of its own, which the browser skips whole once it is out of the reader's reach (`far.ts`). A row stays in its group for
// life, so nothing is drawn anew as rows come around it: older ones in groups of their own above, new ones in the last
// group until it is full.
//
// A group either lies in the column or hangs past it (`plain-list.module.css`, `.hang`). Rows there as the list
// opened lie in it, and so do older ones; what came later hangs, and moves nobody above it however it grows.

/** Rows in a group: few, as one is laid out whole as it comes near, in one frame with the reader's scroll. */
export const GROUP_ROWS = 5;

/** A group: the rows from `from` up to `to`, by their index. */
export type Group = { readonly id: number; readonly hangs: boolean; readonly from: number; readonly to: number };

/** The rows drawn in their groups, and each row's group by its render key. */
export type Grouped = {
	readonly groups: readonly Group[];
	readonly of: ReadonlyMap<string, Group>;
	readonly next: number;
};

const NONE: Grouped = { groups: [], of: new Map(), next: 0 };

/**
 * The rows `keys[start]` and later in their groups: a row of `before` in the one it had, older ones in new groups above
 * those. A new one joins the group around or before it while that has room, else starts another. With none of `before`
 * left, the list opens: rows from `settled` on may still change and hang.
 */
export function grouped(keys: readonly string[], start: number, settled: number, before: Grouped = NONE): Grouped {
	const groups: Group[] = [];
	const of = new Map<string, Group>();
	let next = before.next;
	let first = start;
	while (first < keys.length && !before.of.has(keys[first]!)) first += 1;
	const opening = first === keys.length;
	const close = (group: number, past: boolean, from: number, to: number) => {
		const made = { id: group, hangs: past, from, to };
		groups.push(made);
		for (let at = from; at < to; at++) of.set(keys[at]!, made);
	};
	if (opening) {
		for (const [from, to, hangs] of [
			[start, Math.max(start, settled), false],
			[Math.max(start, settled), keys.length, true],
		] as const)
			for (let at = from; at < to; at += GROUP_ROWS) close(next++, hangs, at, Math.min(to, at + GROUP_ROWS));
		return { groups, of, next };
	}
	// From the known rows up: the one short group is the topmost.
	const above = (first - start) % GROUP_ROWS;
	if (above > 0) close(next++, false, start, start + above);
	for (let at = start + above; at < first; at += GROUP_ROWS) close(next++, false, at, at + GROUP_ROWS);
	// The known row at or after each: a new row before one of its own group came among that group's rows.
	const ahead: (Group | undefined)[] = [];
	for (let at = keys.length - 1; at >= first; at--) ahead[at] = before.of.get(keys[at]!) ?? ahead[at + 1];
	let { id, hangs } = ahead[first]!;
	let from = first;
	for (let at = first + 1; at < keys.length; at++) {
		const known = before.of.get(keys[at]!);
		if (known === undefined) {
			if (ahead[at]?.id === id) continue;
			// What comes after the column's last row hangs past it.
			const after = ahead[at] === undefined;
			if (at - from < GROUP_ROWS && (hangs || !after)) continue;
			close(id, hangs, from, at);
			id = next++;
			hangs ||= after;
			from = at;
		} else if (known.id !== id) {
			close(id, hangs, from, at);
			({ id, hangs } = known);
			from = at;
		}
	}
	close(id, hangs, from, keys.length);
	return { groups, of, next };
}
