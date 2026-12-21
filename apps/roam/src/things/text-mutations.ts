// A shared text's mutations (target §4, "A text per thing"), as they travel and as both sides apply them. Every
// character has a stable id (`articulated`'s `IdList`): an insert says "after id X, these characters, with ids from
// (bunch, counter) on"; a delete names an id range. The text's owner applies them in arrival order and drops what it
// can't anchor; a client replays its pending ones over the owner's rows (`text-client.ts`). No transform functions:
// a mutation means the same on every state that knows its ids.
//
// The state is persistent on both sides (an `IdList` and CodeMirror's `Text` rope), so a mutation costs O(edit · log n),
// never the document's length. Mutations travel as tuples, their first element the tag (no field names on the wire).

import { ChangeSet, Text } from "@codemirror/state";
import { int, lit, nullable, type Schema, str, tuple, union } from "@earendil-works/pi-roam/v1";
import { type ElementId, IdList } from "articulated";

/** A bunch id: `<client>.<k>` in base 36, the client's number from the text's owner (short on the wire). */
export const BUNCH_MAX = 32;

/** A bunch id as the wire takes it. */
const Bunch = str({ min: 1, max: BUNCH_MAX });

/** A counter of a bunch. */
const Counter = int({ min: 0 });

/** Inserted text: well-formed UTF-16, checked where it is applied. */
const Inserted = str({ min: 1 });

/**
 * An insert after id (`bunch`, `counter`) whose ids continue that bunch: (`bunch`, `counter + 1`) on. Tag 0; tag 1 is
 * the same in a word (dropped when its left neighbour was deleted meanwhile: no half words). Typing is mostly this.
 */
export const InsertNext: Schema<InsertNext> = tuple([union([lit(0), lit(1)]), Bunch, Counter, Inserted]);

/**
 * An insert after id (`afterBunch`, `afterCounter`) (`null`: at the start; its counter then 0) whose ids start a run at
 * (`bunch`, `counter`). Tag 2; tag 3 in a word.
 */
export const InsertNew: Schema<InsertNew> = tuple([
	union([lit(2), lit(3)]),
	nullable(Bunch),
	Counter,
	Bunch,
	Counter,
	Inserted,
]);

/**
 * A delete of the present characters from id `start` to id `end` (both included, in the list's order), `length` the
 * characters it covered when made. Tag 4.
 */
export const Delete: Schema<Delete> = tuple([lit(4), Bunch, Counter, Bunch, Counter, int({ min: 1 })]);

/** One mutation, as it travels (see the tuples above). */
export const Mutation: Schema<Mutation> = union([InsertNext, InsertNew, Delete]);

/** An insert continuing its anchor's bunch (see `InsertNext`). */
export type InsertNext = [tag: 0 | 1, bunch: string, counter: number, text: string];

/** An insert starting a run (see `InsertNew`). */
export type InsertNew = [
	tag: 2 | 3,
	afterBunch: string | null,
	afterCounter: number,
	bunch: string,
	counter: number,
	text: string,
];

/** A delete (see `Delete`). */
export type Delete = [
	tag: 4,
	startBunch: string,
	startCounter: number,
	endBunch: string,
	endCounter: number,
	length: number,
];

/** One mutation (see `Mutation`). */
export type Mutation = InsertNext | InsertNew | Delete;

/** A text and its ids, both persistent: every apply answers a new state sharing the rest with the old. */
export type TextState = {
	readonly ids: IdList;
	readonly text: Text;
};

/** A change as CodeMirror takes it: positions in the text before it. */
export type TextChange = { readonly from: number; readonly to: number; readonly insert: string };

/** What applying a mutation did: the new state and its change, or nothing (dropped). */
export type Applied =
	| { readonly kind: "applied"; readonly state: TextState; readonly change: TextChange }
	| { readonly kind: "dropped" };

/**
 * A delete is dropped when the present characters between its ids number more than its `length` plus this: someone
 * typed into the range meanwhile, and deleting their text along would be a loss (jot's rule).
 */
export const DELETE_SLACK = 10;

/** The empty text. */
export const EMPTY: TextState = { ids: IdList.new(), text: Text.empty };

/** `text` as one run of ids, (`bunch`, 0) on: a text loaded from where no ids are kept. */
export function stateOf(text: string, bunch: string): TextState {
	if (text === "") return EMPTY;
	return { ids: IdList.new().insertAfter(null, { bunchId: bunch, counter: 0 }, text.length), text: textOf(text) };
}

/** `text` as CodeMirror's rope: lines split at `\n` only, so a `\r` stays a character (the editor splits the same). */
export function textOf(text: string): Text {
	return Text.of(text.split("\n"));
}

/** `mutation` applied to `state` (see the file's head for what is dropped). */
export function applyMutation(state: TextState, mutation: Mutation): Applied {
	switch (mutation[0]) {
		case 0:
		case 1:
			return insert(
				state,
				{ bunchId: mutation[1], counter: mutation[2] },
				{ bunchId: mutation[1], counter: mutation[2] + 1 },
				mutation[3],
				mutation[0] === 1,
			);
		case 2:
		case 3: {
			const after = mutation[1] === null ? null : { bunchId: mutation[1], counter: mutation[2] };
			return insert(state, after, { bunchId: mutation[3], counter: mutation[4] }, mutation[5], mutation[0] === 3);
		}
		case 4:
			return remove(
				state,
				{ bunchId: mutation[1], counter: mutation[2] },
				{ bunchId: mutation[3], counter: mutation[4] },
				mutation[5],
			);
	}
}

const DROPPED: Applied = { kind: "dropped" };

/** Inserts `content` after `after` with ids from `id` on, unless one of the rules drops it. */
function insert(state: TextState, after: ElementId | null, id: ElementId, content: string, inWord: boolean): Applied {
	const { ids, text } = state;
	if (after !== null && !ids.isKnown(after)) return DROPPED;
	// A resend (its answer was lost): its ids are known already.
	if (ids.isKnown(id) || ids.isKnown({ bunchId: id.bunchId, counter: id.counter + content.length - 1 }))
		return DROPPED;
	if (inWord && after !== null && !ids.has(after)) return DROPPED;
	// Wire input: a lone surrogate would make a text no side can send again.
	if (!content.isWellFormed()) return DROPPED;
	const at = after === null ? 0 : ids.indexOf(after, "left") + 1;
	// Never between the two halves of a surrogate pair.
	if (splitsPair(text, at)) return DROPPED;
	let next: IdList;
	try {
		next = ids.insertAfter(after, id, content.length);
	} catch {
		// Wire input: an id inside the run is known already (a client that broke the id rules). Dropped as a resend is.
		return DROPPED;
	}
	return {
		kind: "applied",
		state: { ids: next, text: text.replace(at, at, textOf(content)) },
		change: { from: at, to: at, insert: content },
	};
}

/** Deletes the present characters from `start` to `end`, unless one of the rules drops it. */
function remove(state: TextState, start: ElementId, end: ElementId, length: number): Applied {
	const { ids, text } = state;
	if (!ids.isKnown(start) || !ids.isKnown(end)) return DROPPED;
	const from = ids.indexOf(start, "right");
	const to = ids.indexOf(end, "left") + 1;
	// Nothing present between them any more (deleted meanwhile), or the range grew by what others typed into it.
	if (to <= from || to - from > length + DELETE_SLACK) return DROPPED;
	if (splitsPair(text, from) || splitsPair(text, to)) return DROPPED;
	return {
		kind: "applied",
		state: { ids: deleteRange(ids, from, to), text: text.replace(from, to, Text.empty) },
		change: { from, to, insert: "" },
	};
}

/** `ids` with the present ids at indexes `from` to `to` (excluded) deleted: O((to - from) · log n). */
function deleteRange(ids: IdList, from: number, to: number): IdList {
	let next = ids;
	// Each delete moves the next present id to `from`.
	for (let left = to - from; left > 0; left--) next = next.delete(next.at(from));
	return next;
}

/** Whether position `at` of `text` falls between the two halves of a surrogate pair. */
export function splitsPair(text: Text, at: number): boolean {
	if (at <= 0 || at >= text.length) return false;
	const pair = text.sliceString(at - 1, at + 1);
	return isHigh(pair.charCodeAt(0)) && isLow(pair.charCodeAt(1));
}

/** Whether UTF-16 code unit `code` is the first half of a surrogate pair. */
export function isHigh(code: number): boolean {
	return code >= 0xd800 && code <= 0xdbff;
}

/** Whether UTF-16 code unit `code` is the second half of a surrogate pair. */
export function isLow(code: number): boolean {
	return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * What `a` and `b` share at their start (`head`) and their end (`tail`, not overlapping the head), never ending between
 * the halves of a surrogate pair: what lies between is the one stretch where they differ. O(the shared length).
 */
export function commonStretch(a: string, b: string): { readonly head: number; readonly tail: number } {
	let head = 0;
	const shorter = Math.min(a.length, b.length);
	while (head < shorter && a.charCodeAt(head) === b.charCodeAt(head)) head++;
	let tail = 0;
	while (tail < shorter - head && a.charCodeAt(a.length - 1 - tail) === b.charCodeAt(b.length - 1 - tail)) tail++;
	if (head > 0 && isHigh(a.charCodeAt(head - 1))) head--;
	if (tail > 0 && isLow(a.charCodeAt(a.length - tail))) tail--;
	return { head, tail };
}

/**
 * The change from `a` to `b` as one stretch (between their common start and end), on a text of `a`'s length: O(n),
 * for a whole text with no rows to go by (a reopen, a whole-text write).
 */
export function changeOf(a: string, b: string): ChangeSet {
	const { head, tail } = commonStretch(a, b);
	if (head + tail >= a.length && head + tail >= b.length) return ChangeSet.empty(a.length);
	return ChangeSet.of({ from: head, to: a.length - tail, insert: textOf(b.slice(head, b.length - tail)) }, a.length);
}

/** The delete of the present characters of `ids` from index `from` to `to` (excluded; `to > from`). */
export function deleteOf(ids: IdList, from: number, to: number): Delete {
	const start = ids.at(from);
	const end = ids.at(to - 1);
	return [4, start.bunchId, start.counter, end.bunchId, end.counter, to - from];
}
