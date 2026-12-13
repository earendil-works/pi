// Which `TargetNames` chunk holds which id (`target-chunks.ts`): stable membership. A More of 50 onto full chunks is
// one new chunk, onto a partial one fills its room and opens one for the rest; an id leaving rebuilds its chunk alone
// (an emptied one is dropped); a reorder, or the same ids again, changes nothing; new ids fill free room first,
// smallest chunk first; the count stays within `ceil(n / 50) + 1` (the smallest dissolved into the others' room); an id
// holding a `,` is left out. A changed chunk's old text retires until every chunk now holding its ids has settled; one
// not ready goes at once.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TARGET_NAMES_CHUNK } from "@earendil-works/p4/v1";
import { type ChunkState, TargetChunks } from "../../src/things/target-chunks.ts";

/** Ids `w<from>` to `w<to - 1>`. */
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, at) => `w${from + at}`);

/** Each chunk's size, in the order they were made. */
const sizes = (chunks: TargetChunks) => chunks.current.map((text) => text.split(",").length);

/** The texts of `after` not in `before`: the chunks made or rebuilt. */
const built = (before: readonly string[], after: readonly string[]) => after.filter((text) => !before.includes(text));

describe("TargetChunks' membership", () => {
	it("cuts the first ids into chunks of 50; a More onto full chunks is one new chunk, the others kept", () => {
		const chunks = new TargetChunks();
		chunks.update(range(0, 100));
		assert.deepEqual(sizes(chunks), [50, 50]);
		const before = chunks.current;
		chunks.update(range(0, 150));
		assert.deepEqual(built(before, chunks.current).length, 1);
		assert.deepEqual(sizes(chunks), [50, 50, 50]);
	});

	it("a More onto a partial chunk fills its room, then opens one for the rest", () => {
		const chunks = new TargetChunks();
		chunks.update(range(0, 120));
		const before = chunks.current;
		chunks.update(range(0, 170));
		assert.deepEqual(sizes(chunks), [50, 50, 50, 20]);
		assert.deepEqual(chunks.current.slice(0, 2), before.slice(0, 2), "the full chunks kept");
		assert.deepEqual(chunks.retiring, [before[2]], "the filled one's old text retires");
	});

	it("an id leaving rebuilds its chunk alone; an emptied chunk is dropped", () => {
		const chunks = new TargetChunks();
		chunks.update(range(0, 150));
		const before = chunks.current;
		chunks.update(range(0, 150).filter((id) => id !== "w60"));
		assert.deepEqual(built(before, chunks.current).length, 1, "one chunk rebuilt");
		assert.deepEqual(chunks.chunkOf("w60"), undefined);
		chunks.update(range(0, 50));
		assert.deepEqual(sizes(chunks), [50]);
	});

	it("a reorder, repeats or the same ids again change nothing", () => {
		const chunks = new TargetChunks();
		chunks.update(range(0, 150));
		const before = chunks.current;
		assert.equal(chunks.update(range(0, 150).reverse()), false);
		assert.equal(chunks.update([...range(0, 150), "w3", "w3"]), false);
		assert.equal(chunks.update(range(0, 150)), false);
		assert.equal(chunks.current, before);
	});

	it("new ids fill free room first, the smallest chunk first", () => {
		const chunks = new TargetChunks();
		chunks.update(range(0, 150));
		const removed = range(0, 150).filter((id) => id !== "w10" && id !== "w60" && id !== "w61");
		chunks.update(removed);
		assert.deepEqual(sizes(chunks), [49, 48, 50]);
		chunks.update([...removed, "x1"]);
		assert.deepEqual(sizes(chunks), [49, 49, 50], "the smallest took it");
		assert.equal(chunks.chunkOf("x1"), chunks.current[1]);
	});

	it("keeps the count within ceil(n / 50) + 1: the smallest dissolves into the others' room", () => {
		const chunks = new TargetChunks();
		chunks.update(range(0, 200));
		// Down to 10, 10, 10 and 50: 80 ids, at most 3 chunks.
		const kept = [...range(0, 10), ...range(50, 60), ...range(100, 110), ...range(150, 200)];
		chunks.update(kept);
		assert.ok(chunks.current.length <= Math.ceil(kept.length / TARGET_NAMES_CHUNK) + 1, "within the bound");
		assert.deepEqual(sizes(chunks).sort(), [20, 10, 50].sort());
		for (const id of kept) assert.notEqual(chunks.chunkOf(id), undefined, `${id} kept`);
	});

	it("leaves out an id holding a `,`: it names no stored target and can't change the others' chunk", () => {
		const chunks = new TargetChunks();
		chunks.update(["one,two", "three"]);
		assert.deepEqual(chunks.current, ["three"], "the id holding a comma left out");
	});
});

describe("TargetChunks' retiring texts", () => {
	/** A state per text: those named ready or settled, the rest loading. */
	const states =
		(ready: readonly string[], settled: readonly string[] = []) =>
		(text: string): ChunkState =>
			ready.includes(text) ? "ready" : settled.includes(text) ? "settled" : "loading";

	it("keeps a ready old text until every chunk holding its ids has settled, whatever its outcome", () => {
		const chunks = new TargetChunks();
		chunks.update(range(0, 120));
		const old = chunks.current[2]!;
		chunks.update(range(0, 170));
		const [filled, opened] = [chunks.current[2]!, chunks.current[3]!];
		assert.equal(chunks.release(states([old, ...chunks.current.slice(0, 2)])), false, "its successor still loads");
		assert.deepEqual(chunks.retiring, [old]);
		// The successor refused (settled, not ready): the old text goes all the same.
		assert.equal(chunks.release(states([old, opened], [filled])), true);
		assert.deepEqual(chunks.retiring, []);
	});

	it("lets go of an old text at once when it isn't ready itself (it answers nothing)", () => {
		const chunks = new TargetChunks();
		chunks.update(range(0, 120));
		chunks.update(range(0, 170));
		assert.equal(chunks.release(states([])), true);
		assert.deepEqual(chunks.retiring, []);
	});

	it("lets go of an emptied chunk's text once nothing holds its ids", () => {
		const chunks = new TargetChunks();
		chunks.update(range(0, 60));
		const old = chunks.current[1]!;
		chunks.update(range(0, 50));
		assert.deepEqual(chunks.retiring, [old]);
		assert.equal(chunks.release(states([old])), true);
	});
});
