// Which `TargetNames` chunk holds which id, for one side of one `useTargetNames` call (`lists-page.ts`; target §14,
// "Names by id"): stable membership, so a page's list changing asks only for what changed. An id keeps its chunk until
// it leaves; new ids fill the chunks' free room first, smallest chunk first, then open chunks of up to
// `TARGET_NAMES_CHUNK`; the order ids come in means nothing (a reorder changes no chunk). While there are more chunks
// than `ceil(n / TARGET_NAMES_CHUNK) + 1` for n ids, the smallest one is dissolved into the others' free room, smallest
// first (the others always have the room: (k − 1) · 50 > n), so the count stays bounded however ids come and go. A chunk
// whose ids change gets a new text (its ids sorted, one `,` between them), so a new object; its old text is kept
// (`retiring`) until every chunk now holding its ids has settled, so the page answers from the old object meanwhile and
// no name is absent while its new object loads (make-before-break). An id that holds a `,` names no stored target (the
// things layer's ids are UUIDs) and would split into others in the text: it is left out.

import { TARGET_NAMES_CHUNK } from "./target-names.ts";

/** Where a chunk's object stands: loading (no answer yet), ready, or settled otherwise (refused, failed, unavailable). */
export type ChunkState = "loading" | "ready" | "settled";

/** One chunk: its ids and their text. */
type Chunk = { readonly ids: Set<string>; text: string };

/** One side's chunks (see the file's head). */
export class TargetChunks {
	readonly #chunks: Chunk[] = [];
	readonly #of = new Map<string, Chunk>();
	/** The texts of chunks whose ids changed, with the ids they held, kept until their successors settle. */
	readonly #retiring = new Map<string, ReadonlySet<string>>();
	/** The ids asked last, as given: what `update` compares with first. */
	#asked: readonly string[] = [];
	#current: readonly string[] = [];
	#retiringTexts: readonly string[] = [];

	/** The texts of the chunks now, one per chunk. */
	get current(): readonly string[] {
		return this.#current;
	}

	/** The texts kept while their ids' chunks settle (see the file's head). */
	get retiring(): readonly string[] {
		return this.#retiringTexts;
	}

	/** The text of the chunk holding `id` now (`undefined`: not asked). */
	chunkOf(id: string): string | undefined {
		return this.#of.get(id)?.text;
	}

	/** The ids retiring text `text` held. */
	retiringIds(text: string): ReadonlySet<string> {
		return this.#retiring.get(text)!;
	}

	/**
	 * Takes the ids asked now (any order, repeats allowed): unchanged ids, one by one, change nothing; else each id that
	 * left goes from its chunk (an emptied chunk is dropped), the new ones fill free room, then new chunks, then the
	 * count is bounded. Answers whether any chunk changed.
	 */
	update(ids: readonly string[]): boolean {
		if (ids === this.#asked || (ids.length === this.#asked.length && ids.every((id, at) => id === this.#asked[at])))
			return false;
		this.#asked = ids;
		const wanted = new Set<string>();
		for (const id of ids) if (!id.includes(",")) wanted.add(id);
		const changed = new Set<Chunk>();
		for (const [id, chunk] of this.#of) {
			if (wanted.has(id)) continue;
			chunk.ids.delete(id);
			this.#of.delete(id);
			changed.add(chunk);
		}
		const coming = [...wanted].filter((id) => !this.#of.has(id));
		this.#fill(coming, changed);
		for (let at = 0; at < coming.length; at += TARGET_NAMES_CHUNK) {
			const chunk: Chunk = { ids: new Set(), text: "" };
			this.#chunks.push(chunk);
			for (const id of coming.slice(at, at + TARGET_NAMES_CHUNK)) this.#put(id, chunk);
			changed.add(chunk);
		}
		this.#bound(wanted.size, changed);
		if (changed.size === 0) return false;
		this.#retext(changed);
		return true;
	}

	/**
	 * Lets go of the retiring texts no longer needed, by where each chunk's object stands (`state`): one that isn't
	 * ready (it answers nothing), and one whose ids' chunks have all settled. Answers whether any went.
	 */
	release(state: (text: string) => ChunkState): boolean {
		let released = false;
		for (const [text, ids] of this.#retiring) {
			if (state(text) === "ready" && !this.#settledFor(ids, state)) continue;
			this.#retiring.delete(text);
			released = true;
		}
		if (released) this.#retiringTexts = [...this.#retiring.keys()];
		return released;
	}

	/** Whether every chunk now holding one of `ids` has settled (none holding any: settled). */
	#settledFor(ids: ReadonlySet<string>, state: (text: string) => ChunkState): boolean {
		for (const id of ids) {
			const text = this.chunkOf(id);
			if (text !== undefined && state(text) === "loading") return false;
		}
		return true;
	}

	/** Puts `coming` (taken from the front) into the chunks' free room, smallest chunk first. */
	#fill(coming: string[], changed: Set<Chunk>): void {
		if (coming.length === 0) return;
		for (const chunk of this.#bySize()) {
			while (chunk.ids.size < TARGET_NAMES_CHUNK && coming.length > 0) {
				this.#put(coming.shift()!, chunk);
				changed.add(chunk);
			}
			if (coming.length === 0) return;
		}
	}

	/** Drops emptied chunks, then dissolves the smallest while there are more than `ceil(n / 50) + 1` for `n` ids. */
	#bound(n: number, changed: Set<Chunk>): void {
		this.#dropEmpty();
		const most = Math.ceil(n / TARGET_NAMES_CHUNK) + 1;
		while (this.#chunks.length > most) {
			const [smallest] = this.#bySize();
			this.#chunks.splice(this.#chunks.indexOf(smallest!), 1);
			changed.add(smallest!);
			const ids = [...smallest!.ids];
			smallest!.ids.clear();
			for (const id of ids) this.#of.delete(id);
			this.#fill(ids, changed);
		}
	}

	/** Takes the chunks left with no id out. */
	#dropEmpty(): void {
		for (let at = this.#chunks.length - 1; at >= 0; at--)
			if (this.#chunks[at]!.ids.size === 0) this.#chunks.splice(at, 1);
	}

	/** The chunks, smallest first (ties in the order they were made). */
	#bySize(): Chunk[] {
		return [...this.#chunks].sort((a, b) => a.ids.size - b.ids.size);
	}

	/** Files `id` in `chunk`. */
	#put(id: string, chunk: Chunk): void {
		chunk.ids.add(id);
		this.#of.set(id, chunk);
	}

	/**
	 * Gives each of `changed` its text now, keeping its old one retiring (unless a chunk holds that text again), and
	 * makes the lists of texts anew.
	 */
	#retext(changed: ReadonlySet<Chunk>): void {
		for (const chunk of changed) {
			if (chunk.text !== "") this.#retiring.set(chunk.text, new Set(chunk.text.split(",")));
			chunk.text = chunk.ids.size === 0 ? "" : [...chunk.ids].sort().join(",");
		}
		this.#current = this.#chunks.map(({ text }) => text);
		for (const text of this.#current) this.#retiring.delete(text);
		this.#retiringTexts = [...this.#retiring.keys()];
	}
}
