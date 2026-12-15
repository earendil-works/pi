// Where selected words lie in a document's Markdown (`source-range.ts`, `wordsIn`): found as they are, or with the
// inline markup the reader doesn't see skipped (bold, inline code), white space runs read as one, a list's and a
// heading's line marks skipped between lines but a number the reader sees mid-line kept; not found across a link's
// address, where the comment covers its blocks whole. A selection in a drawn document:
// `document-view.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { wordsIn } from "../source-range.ts";

/** What of `source` the words matched, or `undefined`. */
function matched(source: string, words: string): string | undefined {
	const found = wordsIn(source, words);
	return found === undefined ? undefined : source.slice(found.start, found.end);
}

describe("selected words in the Markdown", () => {
	it("are found as they are", () => {
		assert.equal(matched("Ship the **first** step.", "first"), "first");
	});

	it("are found across bold and inline code the reader doesn't see", () => {
		assert.equal(matched("Ship the **first** step.", "the first step"), "the **first** step");
		assert.equal(matched("a `code` b", "a code b"), "a `code` b");
	});

	it("are found across lines: a list's items, an ordered list's numbers, a heading and the paragraph after it", () => {
		assert.equal(matched("- one\n- two\n", "one two"), "one\n- two");
		assert.equal(matched("1. one\n2. two", "one two"), "one\n2. two");
		assert.equal(matched("# Title\n\nPara", "Title Para"), "Title\n\nPara");
	});

	it("keep a number the reader sees mid-line", () => {
		assert.equal(matched("version 2. foo", "version 2. foo"), "version 2. foo");
		assert.equal(matched("version 2. foo", "version foo"), undefined);
	});

	it("are not found across a link's address: the comment covers its blocks whole", () => {
		assert.equal(matched("see [docs](https://example.com) now", "see docs now"), undefined);
	});
});
