// The paths at a line a tool's plain output names (`output-paths.ts`): as compilers, test runners, stack traces and
// `grep -n` write them, cut out of the words around them, which stay as written; a time, a count, an address's host
// and a path with no line are words.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type OutputPart, outputParts } from "../output-paths.ts";

/** The paths `output` names, each with its line and its text as written. */
function paths(output: string): readonly (readonly [string, number, string])[] {
	return outputParts(output).flatMap((part) => (part.kind === "path" ? [[part.path, part.line, part.text]] : []));
}

describe("the paths at a line in an output", () => {
	it("finds them as compilers, test runners, stack traces and grep write them", () => {
		assert.deepEqual(paths("src/app.ts:12:5 - error TS2304: Cannot find name 'x'."), [
			["src/app.ts", 12, "src/app.ts:12:5"],
		]);
		assert.deepEqual(paths("src/app.ts(12,5): error TS2304"), [["src/app.ts", 12, "src/app.ts(12,5)"]]);
		assert.deepEqual(paths("    at run (/work/lib/a.js:3:9)"), [["/work/lib/a.js", 3, "/work/lib/a.js:3:9"]]);
		assert.deepEqual(paths("README.md:4:see the notes\n./Makefile.in:20:all:"), [
			["README.md", 4, "README.md:4"],
			["./Makefile.in", 20, "./Makefile.in:20"],
		]);
		assert.deepEqual(paths("C:\\work\\a.ts:7"), [["C:\\work\\a.ts", 7, "C:\\work\\a.ts:7"]]);
		assert.deepEqual(paths("  --> src/main.rs:12:5"), [["src/main.rs", 12, "src/main.rs:12:5"]]);
	});

	it("keeps the words around them as written, in order", () => {
		const output = "a/b.ts:1: one\nc.ts:2:3: two\n";
		const parts = outputParts(output);
		assert.deepEqual(
			parts.map((part: OutputPart) => part.kind),
			["path", "words", "path", "words"],
		);
		assert.equal(parts.map((part) => part.text).join(""), output, "the parts' text is the output's");
	});

	it("leaves a time, a count, an address and a path without a line as words", () => {
		for (const output of [
			"done at 12:30:45",
			"3:4 tests passed",
			"listening on https://localhost:8080/app.js",
			"see http://example.com/a.ts:12",
			"src/app.ts changed",
			"line 0: src/a.ts:0",
		])
			assert.deepEqual(outputParts(output), [{ kind: "words", text: output }], output);
	});
});
