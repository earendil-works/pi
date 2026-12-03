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

// Astra, the c6fedb0e8 look: a fence right after a quote made the author's code a second quote; a code span lost its
// literal characters; a deeper quote kept a `>`.
describe("a message's own code and quoted code", () => {
	it("a fence right after a quote opens the message's own code, `>` lines included", () => {
		const code = "```text\n> this is code, not a quotation\n```";
		assert.deepEqual(messageParts(`> earlier\n${code}`), [
			{ kind: "quote", text: "earlier" },
			{ kind: "text", text: code },
		]);
	});

	it("a fence left open in the message's own words runs to the end", () => {
		const text = "example\n```text\n> still code";
		assert.deepEqual(messageParts(text), [{ kind: "text", text }]);
	});

	it("a fence closes only on its own character, at least as long", () => {
		const text = "````\n```\n> code\n````";
		assert.deepEqual(messageParts(`${text}\n> quoted`), [
			{ kind: "text", text },
			{ kind: "quote", text: "quoted" },
		]);
	});

	it("a code span keeps its words verbatim", () => {
		assert.equal(plainText("Call `__init__` first, not __this__."), "Call __init__ first, not this.");
	});

	it("nested quotes lose every marker; the last line may be an empty quote line", () => {
		const parts = messageParts("reply 🚀\n\n> outer 👩🏽‍💻\n> > inner 🧪\n>");
		assert.deepEqual(parts, [
			{ kind: "text", text: "reply 🚀" },
			{ kind: "quote", text: "outer 👩🏽‍💻\n> inner 🧪" },
		]);
		assert.equal(plainText(parts[1]!.text), "outer 👩🏽‍💻 inner 🧪");
		assert.equal(plainText(messageParts("> outer\n> > inner\n> > > deepest")[0]!.text), "outer inner deepest");
	});
});
