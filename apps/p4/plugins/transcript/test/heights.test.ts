// The kept heights (`list/heights.ts`): per conversation, the 8 shown last; the 9th drops the one shown least recently.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KEPT_CONVERSATIONS, KeptHeights } from "../list/heights.ts";

describe("the kept heights", () => {
	it("keeps the 8 conversations shown last", () => {
		const kept = new KeptHeights();
		kept.of("c0").set("row", 42);
		for (let i = 1; i < KEPT_CONVERSATIONS; i++) kept.of(`c${i}`);
		assert.equal(kept.of("c0").get("row"), 42, "shown again: kept, now the latest");
		kept.of("c8");
		assert.equal(kept.has("c1"), false, "the one shown least recently went");
		assert.equal(kept.has("c0"), true);
	});
});
