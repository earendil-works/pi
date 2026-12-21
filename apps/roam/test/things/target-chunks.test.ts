// Which `TargetNames` chunk holds which id (`target-chunks.ts`): stable membership, as immutable values. A More of 50
// onto full chunks is one new chunk, onto a partial one fills its room and opens one for the rest; an id leaving
// rebuilds its chunk alone; an emptied chunk is dropped before new ids fill the survivors; a reorder, repeats or the
// same ids again give the same value; new ids fill free room first, smallest chunk first; the count stays within
// `ceil(n / 50) + 1` (the smallest dissolved into the others' room), its work linear in the ids (no chunk sort per
// dissolve); an id holding a `,` is left out; nothing given is changed. A changed chunk's old text retires until every
// chunk now holding its ids has settled; one not ready goes at once.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TARGET_NAMES_CHUNK } from "@earendil-works/pi-roam/v1";
import { type ChunkState, type Chunks, NO_CHUNKS, nextChunks, releasedChunks } from "../../src/things/target-chunks.ts";

/** Ids `w<from>` to `w<to - 1>`. */
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, at) => `w${from + at}`);

/** Each chunk's size, in the order they were made. */
const sizes = (chunks: Chunks) => chunks.current.map((text) => text.split(",").length);

/** The texts of `after` not in `before`: the chunks made or rebuilt. */
const built = (before: readonly string[], after: readonly string[]) => after.filter((text) => !before.includes(text));

/** The chunks of `ids` from none. */
const of = (ids: readonly string[]) => nextChunks(NO_CHUNKS, ids);

describe("nextChunks", () => {
	it("cuts the first ids into chunks of 50; a More onto full chunks is one new chunk, the others kept", () => {
		const before = of(range(0, 100));
		assert.deepEqual(sizes(before), [50, 50]);
		const after = nextChunks(before, range(0, 150));
		assert.deepEqual(built(before.current, after.current).length, 1);
		assert.deepEqual(sizes(after), [50, 50, 50]);
		assert.equal(after.chunks[0], before.chunks[0], "an unchanged chunk keeps its object");
	});

	it("a More onto a partial chunk fills its room, then opens one for the rest", () => {
		const before = of(range(0, 120));
		const after = nextChunks(before, range(0, 170));
		assert.deepEqual(sizes(after), [50, 50, 50, 20]);
		assert.deepEqual(after.current.slice(0, 2), before.current.slice(0, 2), "the full chunks kept");
		assert.deepEqual(after.retiringTexts, [before.current[2]], "the filled one's old text retires");
	});

	it("an id leaving rebuilds its chunk alone; an emptied chunk is dropped", () => {
		const before = of(range(0, 150));
		const after = nextChunks(
			before,
			range(0, 150).filter((id) => id !== "w60"),
		);
		assert.deepEqual(built(before.current, after.current).length, 1, "one chunk rebuilt");
		assert.equal(after.of.get("w60"), undefined);
		assert.deepEqual(sizes(nextChunks(after, range(0, 50))), [50]);
	});

	it("drops an emptied chunk before filling: its room is no survivor's", () => {
		const after = nextChunks(of(range(0, 51)), ["w50", "new"]);
		assert.deepEqual(sizes(after), [2], "one chunk: the survivor took the new id");
	});

	it("gives the same value for a reorder, repeats or the same ids again, and changes nothing it is given", () => {
		const before = of(range(0, 150));
		const reordered = nextChunks(before, range(0, 150).reverse());
		assert.equal(reordered.chunks, before.chunks);
		assert.equal(nextChunks(reordered, [...range(0, 150), "w3", "w3"]).chunks, before.chunks);
		const texts = [...before.current];
		nextChunks(before, range(0, 10));
		assert.deepEqual(before.current, texts, "the value given is never changed");
	});

	it("fills free room first, the smallest chunk first", () => {
		const removed = range(0, 150).filter((id) => id !== "w10" && id !== "w60" && id !== "w61");
		const before = nextChunks(of(range(0, 150)), removed);
		assert.deepEqual(sizes(before), [49, 48, 50]);
		const after = nextChunks(before, [...removed, "x1"]);
		assert.deepEqual(sizes(after), [49, 49, 50], "the smallest took it");
		assert.equal(after.of.get("x1"), after.chunks[1]);
	});

	it("keeps the count within ceil(n / 50) + 1: the smallest dissolves into the others' room", () => {
		const kept = [...range(0, 10), ...range(50, 60), ...range(100, 110), ...range(150, 200)];
		const after = nextChunks(of(range(0, 200)), kept);
		assert.ok(after.current.length <= Math.ceil(kept.length / TARGET_NAMES_CHUNK) + 1, "within the bound");
		assert.deepEqual(
			sizes(after).sort((a, b) => a - b),
			[10, 20, 50],
		);
		for (const id of kept) assert.notEqual(after.of.get(id), undefined, `${id} kept`);
	});

	// Re-sorting every chunk per dissolve would be quadratic in the chunks for a bulk removal: one queue serves a change.
	// A pure function has no context to count through, so the test counts the builtins it calls (patched for the one
	// synchronous call, restored in `finally`).
	it("does work linear in the ids for a bulk removal: twice the chunks, about twice the sets' work, no chunk sort", () => {
		const work = (chunkCount: number) => {
			const all = range(0, chunkCount * TARGET_NAMES_CHUNK);
			const kept = all.filter((_, at) => at % 2 === 0);
			const before = of(all);
			const { add } = Set.prototype;
			const { sort } = Array.prototype;
			let adds = 0;
			let comparedSorts = 0;
			Set.prototype.add = function (this: Set<unknown>, value: unknown) {
				adds++;
				return add.call(this, value);
			};
			Array.prototype.sort = function (this: unknown[], compare?: (a: unknown, b: unknown) => number) {
				if (compare !== undefined) comparedSorts++;
				return sort.call(this, compare);
			};
			let after: Chunks;
			try {
				after = nextChunks(before, kept);
			} finally {
				Set.prototype.add = add;
				Array.prototype.sort = sort;
			}
			assert.ok(after.current.length <= Math.ceil(kept.length / TARGET_NAMES_CHUNK) + 1, "within the bound");
			assert.deepEqual(new Set(after.current.flatMap((text) => text.split(","))), new Set(kept));
			return { adds, comparedSorts };
		};
		const [small, large] = [work(40), work(80)];
		assert.deepEqual([small.comparedSorts, large.comparedSorts], [0, 0], "no chunk sorted by a comparison");
		assert.ok(large.adds <= 2.5 * small.adds, `linear: ${small.adds} -> ${large.adds}`);
	});

	it("leaves out an id holding a `,`: it names no stored target and can't change the others' chunk", () => {
		assert.deepEqual(of(["one,two", "three"]).current, ["three"], "the id holding a comma left out");
	});
});

describe("releasedChunks", () => {
	/** A state per text: those named ready or settled, the rest loading. */
	const states =
		(ready: readonly string[], settled: readonly string[] = []) =>
		(text: string): ChunkState =>
			ready.includes(text) ? "ready" : settled.includes(text) ? "settled" : "loading";

	it("keeps a ready old text until every chunk holding its ids has settled, whatever its outcome", () => {
		const before = of(range(0, 120));
		const old = before.current[2]!;
		const after = nextChunks(before, range(0, 170));
		const [filled, opened] = [after.current[2]!, after.current[3]!];
		const waiting = releasedChunks(after, states([old, ...after.current.slice(0, 2)]));
		assert.equal(waiting, after, "its successor still loads");
		// The successor refused (settled, not ready): the old text goes all the same.
		assert.deepEqual(releasedChunks(after, states([old, opened], [filled])).retiringTexts, []);
	});

	it("lets go of an old text at once when it isn't ready itself (it answers nothing)", () => {
		const after = nextChunks(of(range(0, 120)), range(0, 170));
		assert.deepEqual(releasedChunks(after, states([])).retiringTexts, []);
	});

	it("retires nothing for an emptied chunk: none of its ids is asked any more", () => {
		const before = of(range(0, 60));
		const after = nextChunks(before, range(0, 50));
		assert.deepEqual(after.retiringTexts, [], "the emptied chunk's text left at once");
	});
});
