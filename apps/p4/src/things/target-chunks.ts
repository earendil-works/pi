// Which `TargetNames` chunk holds which id, for one side of one `useTargetNames` call (`lists-page.ts`; target §14,
// "Names by id"): stable membership, so a page's list changing asks only for what changed. An immutable value
// (`Chunks`) and the pure functions that make the next one (`nextChunks`, `releasedChunks`): a hook keeps it in React
// state. An id keeps its chunk until it leaves; a chunk left empty is dropped first; new ids then fill the chunks' free
// room, smallest chunk first (ties: the older first), then open chunks of up to `TARGET_NAMES_CHUNK`; the order ids come
// in means nothing (a reorder changes no chunk). While there are more chunks than `ceil(n / TARGET_NAMES_CHUNK) + 1` for
// n ids, the smallest is dissolved into the others' free room, smallest first (the others always have the room:
// (k − 1) · 50 > n), so the count stays bounded however ids come and go. One smallest-first queue serves a whole change,
// so a change costs O(n + k log k) for n ids in k chunks. A chunk whose ids change gets a new text (its ids sorted, one
// `,` between them), so a new object; its old text is kept (`retiring`) until every chunk now holding its ids has
// settled, so the page answers from the old object meanwhile and no name is absent while its new object loads
// (make-before-break). An id that holds a `,` names no stored target (the things layer's ids are UUIDs) and would split
// into others in the text: it is left out.

import { TARGET_NAMES_CHUNK } from "./target-names.ts";

/** Where a chunk's object stands: loading (no answer yet), ready, or settled otherwise (refused, failed, unavailable). */
export type ChunkState = "loading" | "ready" | "settled";

/** One chunk: its ids, their text, and when it was made (the tie-break of the smallest-first order). */
type Chunk = { readonly ids: ReadonlySet<string>; readonly text: string; readonly made: number };

/** One side's chunks (see the file's head). Never changed: the functions below make the next one. */
export type Chunks = {
	/** The ids asked last, as given: what `nextChunks` compares with first. */
	readonly asked: readonly string[];
	/** The chunks now, in the order they were made. */
	readonly chunks: readonly Chunk[];
	/** The chunk holding each id now. */
	readonly of: ReadonlyMap<string, Chunk>;
	/** The texts of the chunks now, one per chunk. */
	readonly current: readonly string[];
	/** The texts of chunks whose ids changed, with the ids they held, kept until their successors settle. */
	readonly retiring: ReadonlyMap<string, ReadonlySet<string>>;
	/** `retiring`'s texts. */
	readonly retiringTexts: readonly string[];
	/** The next chunk's `made`. */
	readonly made: number;
};

/** No chunks: where a side starts. */
export const NO_CHUNKS: Chunks = {
	asked: [],
	chunks: [],
	of: new Map(),
	current: [],
	retiring: new Map(),
	retiringTexts: [],
	made: 0,
};

/**
 * A chunk while a change is worked out: the chunk it was (none: new), and its ids of its own once they change (a copy
 * made at the first change; a new chunk's from the start).
 */
type Working = { readonly before: Chunk | undefined; own: Set<string> | undefined; readonly made: number };

/** A working chunk's ids now. */
function idsOf(chunk: Working): ReadonlySet<string> {
	return chunk.own ?? chunk.before!.ids;
}

/**
 * The chunks after the ids asked become `ids` (any order, repeats allowed): `previous` itself when they are the same
 * ids, one by one, or when no chunk changes; else the next value, sharing every chunk, map and array that didn't change.
 */
export function nextChunks(previous: Chunks, ids: readonly string[]): Chunks {
	const asked = previous.asked;
	if (ids === asked || (ids.length === asked.length && ids.every((id, at) => id === asked[at]))) return previous;
	const wanted = new Set<string>();
	for (const id of ids) if (!id.includes(",")) wanted.add(id);
	const left: string[] = [];
	const live: Working[] = [];
	for (const chunk of previous.chunks) {
		let kept: Set<string> | undefined;
		for (const id of chunk.ids) {
			if (wanted.has(id)) continue;
			kept ??= new Set(chunk.ids);
			kept.delete(id);
			left.push(id);
		}
		// An emptied chunk is dropped before anything fills: its room is no survivor's, and its text retires nothing.
		if (kept === undefined) live.push({ before: chunk, own: undefined, made: chunk.made });
		else if (kept.size > 0) live.push({ before: chunk, own: kept, made: chunk.made });
	}
	const coming: string[] = [];
	for (const id of wanted) if (!previous.of.has(id)) coming.push(id);
	if (left.length === 0 && coming.length === 0) return { ...previous, asked: ids };
	let made = previous.made;
	const queue = new SmallestFirst(live);
	let at = fill(queue, coming, 0);
	for (; at < coming.length; at += TARGET_NAMES_CHUNK) {
		const chunk: Working = {
			before: undefined,
			own: new Set(coming.slice(at, at + TARGET_NAMES_CHUNK)),
			made: made++,
		};
		live.push(chunk);
		queue.push(chunk);
	}
	const dissolved = bound(queue, live.length, wanted.size);
	return settle(previous, ids, live, dissolved, left, made);
}

/**
 * Puts `coming[at…]` into the free room of the chunks in `queue`, smallest first, each filled until it is full or
 * nothing is left (one with room left goes back into the queue); answers the index of the first id not placed.
 */
function fill(queue: SmallestFirst, coming: readonly string[], at: number): number {
	while (at < coming.length) {
		const chunk = queue.pop();
		if (chunk === undefined) break;
		// The smallest is full: so is every other.
		if (idsOf(chunk).size >= TARGET_NAMES_CHUNK) {
			queue.push(chunk);
			break;
		}
		chunk.own ??= new Set(chunk.before!.ids);
		while (chunk.own.size < TARGET_NAMES_CHUNK && at < coming.length) chunk.own.add(coming[at++]!);
		queue.push(chunk);
	}
	return at;
}

/**
 * Dissolves the smallest chunk into the others while `count` chunks exceed `ceil(n / 50) + 1` for `n` ids; answers the
 * dissolved ones.
 */
function bound(queue: SmallestFirst, count: number, n: number): ReadonlySet<Working> {
	const most = Math.ceil(n / TARGET_NAMES_CHUNK) + 1;
	const dissolved = new Set<Working>();
	for (; count > most; count--) {
		const smallest = queue.pop()!;
		dissolved.add(smallest);
		// The others have the room (see the file's head): every id is placed.
		fill(queue, [...idsOf(smallest)], 0);
	}
	return dissolved;
}

/**
 * The next value from a change worked out: `live` less `dissolved` (in the order they were made: the previous chunks,
 * then the new ones), each changed one with its new text and its old text retiring, as the `dissolved` ones retire
 * theirs (an emptied chunk retires nothing: none of its ids is asked any more); the ids that `left` dropped and the
 * moved ones filed anew.
 */
function settle(
	previous: Chunks,
	asked: readonly string[],
	live: readonly Working[],
	dissolved: ReadonlySet<Working>,
	left: readonly string[],
	made: number,
): Chunks {
	const retiring = new Map(previous.retiring);
	const of = new Map(previous.of);
	for (const id of left) of.delete(id);
	const chunks: Chunk[] = [];
	for (const working of live) {
		if (dissolved.has(working)) {
			if (working.before !== undefined) retiring.set(working.before.text, working.before.ids);
			continue;
		}
		if (working.own === undefined) {
			chunks.push(working.before!);
			continue;
		}
		if (working.before !== undefined) retiring.set(working.before.text, working.before.ids);
		const chunk: Chunk = { ids: working.own, text: [...working.own].sort().join(","), made: working.made };
		for (const id of chunk.ids) of.set(id, chunk);
		chunks.push(chunk);
	}
	const current = chunks.map(({ text }) => text);
	for (const text of current) retiring.delete(text);
	return { asked, chunks, of, current, retiring, retiringTexts: [...retiring.keys()], made };
}

/**
 * `chunks` without the retiring texts no longer needed, by where each chunk's object stands (`state`): one that isn't
 * ready (it answers nothing), and one whose ids' chunks have all settled; `chunks` itself when none goes.
 */
export function releasedChunks(chunks: Chunks, state: (text: string) => ChunkState): Chunks {
	let retiring: Map<string, ReadonlySet<string>> | undefined;
	for (const [text, ids] of chunks.retiring) {
		if (state(text) === "ready" && !settledFor(chunks, ids, state)) continue;
		retiring ??= new Map(chunks.retiring);
		retiring.delete(text);
	}
	if (retiring === undefined) return chunks;
	return { ...chunks, retiring, retiringTexts: [...retiring.keys()] };
}

/** Whether every chunk now holding one of `ids` has settled (none holding any: settled). */
function settledFor(chunks: Chunks, ids: ReadonlySet<string>, state: (text: string) => ChunkState): boolean {
	for (const id of ids) {
		const chunk = chunks.of.get(id);
		if (chunk !== undefined && state(chunk.text) === "loading") return false;
	}
	return true;
}

/** Chunks while a change is worked out, smallest first (ties: the older first): a binary heap. */
class SmallestFirst {
	readonly #heap: Working[] = [];

	constructor(chunks: readonly Working[]) {
		for (const chunk of chunks) this.push(chunk);
	}

	push(chunk: Working): void {
		const heap = this.#heap;
		heap.push(chunk);
		for (let at = heap.length - 1; at > 0; ) {
			const parent = (at - 1) >> 1;
			if (!before(heap[at]!, heap[parent]!)) break;
			[heap[at], heap[parent]] = [heap[parent]!, heap[at]!];
			at = parent;
		}
	}

	pop(): Working | undefined {
		const heap = this.#heap;
		const top = heap[0];
		const last = heap.pop();
		if (heap.length === 0 || last === undefined) return top;
		heap[0] = last;
		for (let at = 0; ; ) {
			const [left, right] = [2 * at + 1, 2 * at + 2];
			let least = at;
			if (left < heap.length && before(heap[left]!, heap[least]!)) least = left;
			if (right < heap.length && before(heap[right]!, heap[least]!)) least = right;
			if (least === at) break;
			[heap[at], heap[least]] = [heap[least]!, heap[at]!];
			at = least;
		}
		return top;
	}
}

/** Whether chunk `a` comes before `b` smallest first: fewer ids, or as many and made earlier. */
function before(a: Working, b: Working): boolean {
	const [sizeA, sizeB] = [idsOf(a).size, idsOf(b).size];
	return sizeA < sizeB || (sizeA === sizeB && a.made < b.made);
}
