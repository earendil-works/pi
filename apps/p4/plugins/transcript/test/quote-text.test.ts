// A message's quotes read from its text (`quote-text.ts`; Ramiz's c6fedb0e8): the parts in order, a `>` inside the
// message's own fenced code kept as code, and quoted Markdown as one line of plain text.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { messageParts, plainText } from "../quote-text.ts";

describe("a message's parts", () => {
	it("are its quotes and its own words, in order; a blank line ends a quote", () => {
		assert.deepEqual(messageParts("> first quote\n> its second line\n\nmy words\n\n> second quote\n\nmore words"), [
			{ kind: "quote", text: "first quote\nits second line" },
			{ kind: "text", text: "my words" },
			{ kind: "quote", text: "second quote" },
			{ kind: "text", text: "more words" },
		]);
	});

	it("keep a `>` inside the message's own fenced code as code", () => {
		const text = "look:\n```\n> not a quote\n```";
		assert.deepEqual(messageParts(text), [{ kind: "text", text }]);
	});

	it("are the whole text when nothing is quoted", () => {
		assert.deepEqual(messageParts("just words\n\nin two paragraphs"), [
			{ kind: "text", text: "just words\n\nin two paragraphs" },
		]);
	});
});

describe("quoted Markdown as plain text", () => {
	it("drops the markers of emphasis, code, links, headings and lists, on one line", () => {
		assert.equal(
			plainText("# Title\n- **bold** and _italic_\n- `code` and [a link](https://example.com)"),
			"Title bold and italic code and a link",
		);
	});

	it("drops fences and keeps the code's words", () => {
		assert.equal(plainText("```ts\nconst a = 1;\n```"), "const a = 1;");
	});
});
