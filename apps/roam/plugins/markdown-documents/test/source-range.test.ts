// Where selected words lie in a document's Markdown (`source-range.ts`, `wordsIn`): found as they are, or with the
// inline markup the reader doesn't see skipped (bold, inline code), white space runs read as one, a list's and a
// heading's line marks skipped between lines but a number the reader sees mid-line kept; not found across a link's
// address, where the comment covers its blocks whole; matches counted by where they start, overlapping ones too; which
// match of them starts at a place and where it ends (`matchAt`: the highlight's), none where the words there changed. A selection in a drawn document:
// `comments.component.test.tsx`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countStarting, cut, matchAt, wordsIn } from "../source-range.ts";

/** What of `source` match `occurrence` of the words is, or `undefined`. */
function matched(source: string, words: string, occurrence = 0): string | undefined {
	const found = wordsIn(source, words, occurrence);
	return found === undefined ? undefined : source.slice(found.start, found.end);
}

/** Where match `occurrence` of the words starts in `source`, or `undefined`. */
function startOf(source: string, words: string, occurrence: number): number | undefined {
	return wordsIn(source, words, occurrence)?.start;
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

	it("are the match selected: as many passed over as come before it", () => {
		assert.equal(startOf("take a step, then a step", "step", 1), 20);
	});

	it("count the matches starting before the selection's start, overlapping ones too", () => {
		// The second "ana" of "banana" (from 3): one match starts before it, ending inside it.
		assert.equal(countStarting("banana", "ana", 3), 1);
		assert.equal(countStarting("banana", "ana", 1), 0);
		assert.equal(startOf("banana", "ana", 1), 3);
	});

	it("never start in a link's address, nested parentheses included, nor in an image's alt text", () => {
		assert.equal(startOf("[go](https://site/a(b)/draft) draft", "draft", 0), 30);
		assert.equal(startOf("![draft](x.png) draft", "draft", 0), 16);
	});

	it("never start in a list item's number or mark, nor in a code fence's info string", () => {
		assert.equal(startOf("1. item 1", "1", 0), 8);
		assert.equal(startOf("```ts\nts here\n```", "ts", 0), 6);
	});

	it("give up within their bound where every start fails late: the comment covers its blocks whole", () => {
		// Each of the 18,000 stars starts a match that skips the rest as markup and fails at `x`: about 160 million
		// characters examined without the bound, which stops it at 2 million.
		assert.equal(wordsIn(`${"*".repeat(18_000)}x *z`, "*z"), undefined);
	});
});

describe("the words a draft keeps", () => {
	it("are cut before a character, never between a surrogate pair's halves", () => {
		assert.equal(cut(`ab😀`, 3), "ab");
		assert.equal(cut("abc", 3), "abc");
	});
});

describe("the match at a place", () => {
	it("is counted as `wordsIn` counts, markup skipped, ends past the markup it skips, and none where the words changed", () => {
		const source = "first **first** one first";
		assert.deepEqual(
			[0, 8, 20].map((at) => matchAt(source, "first", at)),
			[
				{ occurrence: 0, end: 5 },
				{ occurrence: 1, end: 13 },
				{ occurrence: 2, end: 25 },
			],
		);
		assert.deepEqual(matchAt(source, "first one", 8), { occurrence: 0, end: 19 }, "the first match of these words");
		assert.equal(matchAt(source, "first", 3), undefined, "no match starts inside a word");
		assert.equal(matchAt("fi-rst", "first", 0), undefined, "the words there changed");
	});
});
