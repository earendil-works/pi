// The changed words of paired lines (`word-diff.ts`): a removed run beside the added run after it, by tokens; lines
// rewritten whole are left unmarked.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parsePatch } from "../patch.ts";
import { pairMarks, wordChanges } from "../word-diff.ts";

describe("changed words", () => {
	it("marks what changed in an edited line", () => {
		assert.deepEqual(pairMarks("return total * 0.9;", "return subtotal * 0.9;"), [[[7, 12]], [[7, 15]]]);
	});

	it("joins neighbouring changed tokens into one range", () => {
		const [before, after] = pairMarks("const a = b + c;", "const a = x - y;")!;
		assert.deepEqual(before, [[10, 15]]);
		assert.deepEqual(after, [[10, 15]]);
	});

	it("leaves a rewritten line unmarked", () => {
		assert.equal(pairMarks("import x from 'y';", "while (true) { go(); }"), undefined);
	});

	it("pairs a removed run with the added run after it, line by line", () => {
		const { rows } = parsePatch(
			["@@ -1,3 +1,3 @@", "-let a = 1;", "-let b = 2;", "+let a = 10;", "+let b = 20;", " done();", ""].join("\n"),
		);
		const marks = wordChanges(rows);
		// Rows: the hunk's head (0), two removed (1, 2), two added (3, 4), one kept (5).
		assert.deepEqual([...marks.keys()].sort(), [1, 2, 3, 4]);
		assert.deepEqual(marks.get(3), [[8, 10]]);
	});

	it("marks nothing for added lines with no removed ones before them", () => {
		const { rows } = parsePatch(["@@ -1 +1,2 @@", " a", "+b", ""].join("\n"));
		assert.equal(wordChanges(rows).size, 0);
	});
});
