// The kept heights (`list/heights.ts`): per conversation, the 8 shown last; the 9th drops the one shown least recently;
// reading one (a render) keeps or drops nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KEPT_CONVERSATIONS, KeptHeights } from "../list/heights.ts";

describe("the kept heights", () => {
	/** Shows conversation `id` as a transcript does: read in its render, shown at its commit. */
	const show = (kept: KeptHeights, id: string) => {
		const heights = kept.of(id);
		kept.shown(id, heights);
		return heights;
	};

	it("keeps the 8 conversations shown last", () => {
		const kept = new KeptHeights();
		const measurements = { width: 640, rows: new Map([["row", 42]]) };
		show(kept, "c0").current = measurements;
		for (let i = 1; i < KEPT_CONVERSATIONS; i++) show(kept, `c${i}`);
		assert.equal(show(kept, "c0").current, measurements, "shown again: kept, now the latest");
		show(kept, "c8");
		assert.equal(kept.has("c1"), false, "the one shown least recently went");
		assert.equal(kept.has("c0"), true);
	});

	// Page audit round 2 (transcript-a P13): reading a conversation's heights in a render promoted it and dropped the
	// least recent one, also for a render React dropped.
	it("reading a conversation's heights keeps and drops nothing", () => {
		const kept = new KeptHeights();
		for (let i = 0; i < KEPT_CONVERSATIONS; i++) show(kept, `c${i}`);
		kept.of("c8");
		assert.equal(kept.has("c0"), true, "nothing dropped");
		assert.equal(kept.has("c8"), false, "nothing kept");
	});
});
