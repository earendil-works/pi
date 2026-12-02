// Names folded and searched (`fold.ts`): folded is decomposed, marks dropped, lower case, the same string when nothing
// changes; a search's folded words each start a word of the name.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { foldName, matches, wordsOf } from "../fold.ts";

describe("a name folded and searched", () => {
	it("folds case and accents, and gives the name itself when nothing changes", () => {
		assert.deepEqual(["Zebra", "Ärger", "apple"].map(foldName), ["zebra", "arger", "apple"]);
		const plain = "already plain";
		assert.equal(foldName(plain), plain);
		assert.deepEqual(["Zebra", "apple", "Arm", "Ärger"].map(foldName).sort(), ["apple", "arger", "arm", "zebra"]);
	});

	it("matches when each of the search's words starts a word of the name", () => {
		assert.deepEqual(wordsOf("Ärger  Box-2"), ["arger", "box", "2"]);
		assert.equal(matches("This device", ["dev"]), true);
		assert.equal(matches("This device", ["vice"]), false);
		assert.equal(matches("Cloud box", ["bo", "cl"]), true);
		assert.equal(matches("Leo's Wish list", wordsOf("li wi")), true);
		assert.equal(matches("anything", []), true);
	});
});
