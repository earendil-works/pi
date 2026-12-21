// The config files' formats (`src/config/formats.ts`): `jsonc` takes comments and trailing commas as pi's formats do,
// `json` refuses them; a BOM is dropped; an empty file is `{}`; a failure says only where, never the input's text.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseConfigText, parseProblemText } from "../../src/config/formats.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("a config file's format", () => {
	it("takes // comments and trailing commas in jsonc, keeping strings that look like them", () => {
		const parsed = parseConfigText("jsonc", bytes('{\n  // a comment\n  "url": "https://a//b", "list": [1, 2,],\n}'));
		assert.deepEqual(parsed, { ok: true, value: { url: "https://a//b", list: [1, 2] }, empty: false });
	});

	// Astra, code review: the comma lookahead ran before the comment was blanked.
	it("takes a trailing comma followed by a line comment, as pi does", () => {
		const parsed = parseConfigText("jsonc", bytes('{"port":9000, // default\n}'));
		assert.deepEqual(parsed, { ok: true, value: { port: 9000 }, empty: false });
	});

	it("refuses comments and trailing commas in json", () => {
		assert.equal(parseConfigText("json", bytes('{ "a": 1, }')).ok, false);
		assert.equal(parseConfigText("json", bytes('{ "a": 1 } // no')).ok, false);
	});

	it("drops a BOM in either format", () => {
		for (const format of ["json", "jsonc"] as const) {
			assert.deepEqual(parseConfigText(format, bytes('\uFEFF{ "a": 1 }')), {
				ok: true,
				value: { a: 1 },
				empty: false,
			});
		}
	});

	it("reads an empty or whitespace-only file as {} in either format, marked empty", () => {
		for (const format of ["json", "jsonc"] as const) {
			for (const text of ["", " \n\t "]) {
				assert.deepEqual(parseConfigText(format, bytes(text)), { ok: true, value: {}, empty: true });
			}
		}
	});

	it("says where a syntax error is, and nothing of the input", () => {
		const parsed = parseConfigText("jsonc", bytes('{\n  "apiKey": "SECRET-MARKER",\n  "b": ]\n}'));
		assert.equal(parsed.ok, false);
		if (parsed.ok) return;
		assert.equal(parsed.kind, "syntax");
		const text = parseProblemText(parsed);
		assert.doesNotMatch(text, /SECRET-MARKER/);
		assert.equal(text, "not valid JSON at line 3, column 8");
	});

	it("gives a comment's line and column as the file's, comments blanked in place", () => {
		const parsed = parseConfigText("jsonc", bytes('{\n  // x\n  "a": 1,\n  "b": x\n}'));
		assert.equal(parsed.ok, false);
		if (parsed.ok) return;
		assert.deepEqual([parsed.line, parsed.column], [4, 8]);
	});

	it("refuses a number out of range as no strict JSON", () => {
		const parsed = parseConfigText("json", bytes('{ "a": 1e500 }'));
		assert.equal(parsed.ok, false);
		if (parsed.ok) return;
		assert.equal(parsed.kind, "range");
		assert.equal(parseProblemText(parsed), "a number out of range at line 1, column 8");
	});
});
