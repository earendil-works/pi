// The words that changed between a removed line and the added line that took its place (`wordChanges`), so a diff marks
// them inside the lines. A hunk's run of removed lines and the run of added lines after it pair line by line; each pair
// is compared by tokens (words, runs of spaces, single other characters) with a longest common subsequence. Long lines
// and pairs that share too little are left unmarked: there the whole line changed, and marking it all says nothing.

import type { DiffRow } from "./patch.ts";

/** Character ranges `[start, end)` of a line's text that changed. */
export type Marks = readonly (readonly [number, number])[];

/** The tokens compared at most per line: past it a pair is left unmarked (the cost is their product). */
const TOKENS_MAX = 400;

/** A token: a word, a run of white space, or one other character. */
const TOKEN = /\w+|\s+|[^\w\s]/gu;

/**
 * The changed ranges of the removed and added lines of `rows` that pair up, by row index: a run of removed lines
 * directly followed by a run of added lines pairs its lines in order, the longer run's rest unpaired.
 */
export function wordChanges(rows: readonly DiffRow[]): ReadonlyMap<number, Marks> {
	const marks = new Map<number, Marks>();
	for (let at = 0; at < rows.length; ) {
		const removed = runOf(rows, at, "remove");
		const added = runOf(rows, at + removed, "add");
		if (removed === 0 || added === 0) {
			at += Math.max(1, removed + added);
			continue;
		}
		for (let pair = 0; pair < Math.min(removed, added); pair++) {
			const before = rows[at + pair]!;
			const after = rows[at + removed + pair]!;
			if (before.kind !== "line" || after.kind !== "line") continue;
			const marked = pairMarks(before.text, after.text);
			if (marked === undefined) continue;
			marks.set(at + pair, marked[0]);
			marks.set(at + removed + pair, marked[1]);
		}
		at += removed + added;
	}
	return marks;
}

/** How many rows from `at` are lines changed as `change`. */
function runOf(rows: readonly DiffRow[], at: number, change: "add" | "remove"): number {
	let end = at;
	while (end < rows.length) {
		const row = rows[end]!;
		if (row.kind !== "line" || row.change !== change) break;
		end++;
	}
	return end - at;
}

/**
 * The changed ranges of `before` and of `after`, compared by tokens; none when either is too long, or when they share
 * less than a third of their characters (the line was rewritten, not edited).
 */
export function pairMarks(before: string, after: string): readonly [Marks, Marks] | undefined {
	const a = before.match(TOKEN) ?? [];
	const b = after.match(TOKEN) ?? [];
	if (a.length > TOKENS_MAX || b.length > TOKENS_MAX) return undefined;
	const kept = commonTokens(a, b);
	let shared = 0;
	for (let index = 0; index < a.length; index++) if (kept.a[index]) shared += a[index]!.length;
	if (shared * 3 < Math.max(before.length, after.length)) return undefined;
	return [rangesOf(a, kept.a), rangesOf(b, kept.b)];
}

/** Which tokens of `a` and of `b` a longest common subsequence keeps. */
function commonTokens(
	a: readonly string[],
	b: readonly string[],
): { readonly a: readonly boolean[]; readonly b: readonly boolean[] } {
	const width = b.length + 1;
	// lengths[i * width + j]: the longest common subsequence of a[i..] and b[j..].
	const lengths = new Uint16Array((a.length + 1) * width);
	for (let i = a.length - 1; i >= 0; i--)
		for (let j = b.length - 1; j >= 0; j--)
			lengths[i * width + j] =
				a[i] === b[j]
					? lengths[(i + 1) * width + j + 1]! + 1
					: Math.max(lengths[(i + 1) * width + j]!, lengths[i * width + j + 1]!);
	const keptA = new Array<boolean>(a.length).fill(false);
	const keptB = new Array<boolean>(b.length).fill(false);
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			keptA[i++] = true;
			keptB[j++] = true;
		} else if (lengths[(i + 1) * width + j]! >= lengths[i * width + j + 1]!) i++;
		else j++;
	}
	return { a: keptA, b: keptB };
}

/**
 * The character ranges of `tokens` not `kept`, joined where only white space stands between them: `b + c` changed to
 * `x - y` reads as one change, not three.
 */
function rangesOf(tokens: readonly string[], kept: readonly boolean[]): Marks {
	const ranges: [number, number][] = [];
	let offset = 0;
	// Where the white space kept since the last range started, if only white space was kept since.
	let gap: number | undefined;
	for (let index = 0; index < tokens.length; index++) {
		const token = tokens[index]!;
		const end = offset + token.length;
		const last = ranges.at(-1);
		if (!kept[index]) {
			if (last !== undefined && (last[1] === offset || gap === last[1])) last[1] = end;
			else ranges.push([offset, end]);
			gap = undefined;
		} else if (last !== undefined && token.trim() === "" && (gap === last[1] || last[1] === offset)) gap = last[1];
		else gap = undefined;
		offset = end;
	}
	return ranges;
}
