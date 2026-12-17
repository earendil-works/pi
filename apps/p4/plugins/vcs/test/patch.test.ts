// A file's unified diff read into rows (`patch.ts`): its head's notes, hunks, each line's numbers and sides, the end
// of a file without a newline.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parsePatch } from "../patch.ts";

const MODIFIED = [
	"diff --git a/src/a.ts b/src/a.ts",
	"index 1111111..2222222 100644",
	"--- a/src/a.ts",
	"+++ b/src/a.ts",
	"@@ -1,3 +1,4 @@ function top()",
	" one",
	"-two",
	"+two!",
	"+two and a half",
	" three",
	"@@ -10,2 +11,2 @@",
	" ten",
	"-eleven",
	"\\ No newline at end of file",
	"+eleven!",
	"\\ No newline at end of file",
	"",
].join("\n");

describe("a patch read", () => {
	it("numbers each line on its sides and gathers each side's code", () => {
		const parsed = parsePatch(MODIFIED);
		const lines = parsed.rows.filter((row) => row.kind === "line");
		assert.deepEqual(
			lines.map((row) => [row.change, row.old, row.new, row.text]),
			[
				["same", 1, 1, "one"],
				["remove", 2, undefined, "two"],
				["add", undefined, 2, "two!"],
				["add", undefined, 3, "two and a half"],
				["same", 3, 4, "three"],
				["same", 10, 11, "ten"],
				["remove", 11, undefined, "eleven"],
				["add", undefined, 12, "eleven!"],
			],
		);
		assert.deepEqual(parsed.old, ["one", "two", "three", "ten", "eleven"]);
		assert.deepEqual(parsed.new, ["one", "two!", "two and a half", "three", "ten", "eleven!"]);
	});

	it("keeps each hunk's start and section", () => {
		const hunks = parsePatch(MODIFIED).rows.filter((row) => row.kind === "hunk");
		assert.deepEqual(
			hunks.map((row) => [row.oldStart, row.newStart, row.section]),
			[
				[1, 1, "function top()"],
				[10, 11, ""],
			],
		);
	});

	it("marks the lines a file ends without a newline after", () => {
		const lines = parsePatch(MODIFIED).rows.filter((row) => row.kind === "line");
		assert.deepEqual(
			lines.filter((row) => row.noNewline).map((row) => row.text),
			["eleven", "eleven!"],
		);
	});

	it("notes a rename, a mode change, a new file and a binary one", () => {
		const renamed = parsePatch(
			"diff --git a/a b/b\nsimilarity index 100%\nrename from a\nrename to b\nold mode 100644\nnew mode 100755\n",
		);
		assert.deepEqual(renamed.notes, [
			{ kind: "renamed", from: "a" },
			{ kind: "mode", from: "100644", to: "100755" },
		]);
		assert.equal(renamed.rows.length, 0);
		const binary = parsePatch(
			"diff --git a/x.png b/x.png\nnew file mode 100644\nBinary files /dev/null and b/x.png differ\n",
		);
		assert.deepEqual(binary.notes, [{ kind: "new", mode: "100644" }, { kind: "binary" }]);
	});

	it("reads an empty patch as no rows", () => {
		assert.deepEqual(parsePatch(""), { notes: [], rows: [], old: [], new: [] });
	});
});
