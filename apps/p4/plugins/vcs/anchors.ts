// Where a review's threads show in a file's diff (`placeThreads`): a thread is found by its anchor's last line on its
// side, at its number when that line's text is still the anchor's, else wherever the anchor's lines stand together on
// that side; a thread found nowhere is outdated (its lines changed or left the range), listed apart rather than lost.

import type { Comment, Side } from "./contract.ts";
import type { DiffRow } from "./patch.ts";

/** A thread: its first comment (which holds the anchor) and its replies, oldest first. */
export type Thread = { readonly start: Comment; readonly replies: readonly Comment[] };

/** Where a file's threads show: after which row (by index), and the ones found nowhere. */
export type Placed = {
	readonly at: ReadonlyMap<number, readonly Thread[]>;
	readonly outdated: readonly Thread[];
};

/** `comments` as threads, in the order their first comments were written. */
export function threadsOf(comments: readonly Comment[]): Thread[] {
	const starts: Comment[] = [];
	const replies = new Map<string, Comment[]>();
	for (const comment of comments) {
		if (comment.parent === "") starts.push(comment);
		else {
			const list = replies.get(comment.parent) ?? [];
			list.push(comment);
			replies.set(comment.parent, list);
		}
	}
	return starts.map((start) => ({ start, replies: replies.get(start.comment) ?? [] }));
}

/** Where `threads` (a file's) show among `rows` (see the file's head). */
export function placeThreads(rows: readonly DiffRow[], threads: readonly Thread[]): Placed {
	const at = new Map<number, Thread[]>();
	const outdated: Thread[] = [];
	for (const thread of threads) {
		const row = rowOf(rows, thread.start.anchor);
		if (row === undefined) {
			outdated.push(thread);
			continue;
		}
		const list = at.get(row) ?? [];
		list.push(thread);
		at.set(row, list);
	}
	return { at, outdated };
}

/** The row an anchor's last line is at, by number first, then by its lines' text; none when it is gone. */
function rowOf(
	rows: readonly DiffRow[],
	anchor: { readonly side: Side; readonly endLine: number; readonly quote: readonly string[] },
): number | undefined {
	const { side, endLine, quote } = anchor;
	const last = quote.at(-1);
	for (let index = 0; index < rows.length; index++) {
		const row = rows[index]!;
		if (row.kind === "line" && row[side] === endLine && (last === undefined || row.text === last)) return index;
	}
	if (last === undefined) return undefined;
	// The side's rows in order, to find the quote's lines standing together.
	const onSide: number[] = [];
	for (let index = 0; index < rows.length; index++) {
		const row = rows[index]!;
		if (row.kind === "line" && row[side] !== undefined) onSide.push(index);
	}
	for (let start = 0; start + quote.length <= onSide.length; start++) {
		let same = true;
		for (let offset = 0; offset < quote.length && same; offset++) {
			const row = rows[onSide[start + offset]!]!;
			same = row.kind === "line" && row.text === quote[offset];
		}
		if (same) return onSide[start + quote.length - 1];
	}
	return undefined;
}
