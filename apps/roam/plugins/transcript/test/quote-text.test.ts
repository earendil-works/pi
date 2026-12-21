// A message's quotes read from its text (`quote-text.ts`; Ramiz's c6fedb0e8): the parts in order, each run of the
// message's own words with where it starts in the text, each quote's lines as runs of the text without their `>`, a
// `>` inside the message's own fenced code kept as code, and quoted Markdown as one line of plain text.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type MessagePart, messageParts, plainText } from "../quote-text.ts";

/** `parts` without the quotes' lines (pinned on their own). */
const shapes = (parts: readonly MessagePart[]) =>
	parts.map((part) => (part.kind === "quote" ? { kind: part.kind, text: part.text } : part));

describe("a message's parts", () => {
	it("are its quotes and its own words, in order; a blank line ends a quote", () => {
		assert.deepEqual(
			shapes(messageParts("> first quote\n> its second line\n\nmy words\n\n> second quote\n\nmore words")),
			[
				{ kind: "quote", text: "first quote\nits second line" },
				{ kind: "text", text: "my words", at: 33 },
				{ kind: "quote", text: "second quote" },
				{ kind: "text", text: "more words", at: 59 },
			],
		);
	});

	it("start each run of the message's own words where it is in the text, past blank lines and indents", () => {
		const text = "> quoted\n\n   @Leo look\nhere\n> again\n\nlast";
		for (const part of messageParts(text))
			if (part.kind === "text") assert.equal(text.slice(part.at, part.at + part.text.length), part.text);
		assert.deepEqual(
			messageParts(text).flatMap((part) => (part.kind === "text" ? [part.at] : [])),
			[13, 37],
			"each run's start",
		);
	});

	// Astra, ERNDL-1496 review round 1 (must 11): a mention placed in a quote is found in the quote's lines by place.
	it("give each quote's lines as runs of the text without their `>`", () => {
		const text = "> @Plan first\n>   second\n\nmine";
		const quote = messageParts(text)[0]!;
		assert.equal(quote.kind, "quote");
		if (quote.kind !== "quote") return;
		assert.deepEqual(quote.lines, [
			{ text: "@Plan first", at: 2 },
			{ text: "  second", at: 16 },
		]);
		for (const line of quote.lines) assert.equal(text.slice(line.at, line.at + line.text.length), line.text);
	});

	it("keep a `>` inside the message's own fenced code as code", () => {
		const text = "look:\n```\n> not a quote\n```";
		assert.deepEqual(shapes(messageParts(text)), [{ kind: "text", text, at: 0 }]);
	});

	it("are the whole text when nothing is quoted", () => {
		assert.deepEqual(shapes(messageParts("just words\n\nin two paragraphs")), [
			{ kind: "text", text: "just words\n\nin two paragraphs", at: 0 },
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
		assert.deepEqual(shapes(messageParts(`> earlier\n${code}`)), [
			{ kind: "quote", text: "earlier" },
			{ kind: "text", text: code, at: 10 },
		]);
	});

	it("a fence left open in the message's own words runs to the end", () => {
		const text = "example\n```text\n> still code";
		assert.deepEqual(shapes(messageParts(text)), [{ kind: "text", text, at: 0 }]);
	});

	it("a fence closes only on its own character, at least as long", () => {
		const text = "````\n```\n> code\n````";
		assert.deepEqual(shapes(messageParts(`${text}\n> quoted`)), [
			{ kind: "text", text, at: 0 },
			{ kind: "quote", text: "quoted" },
		]);
	});

	it("a code span keeps its words verbatim", () => {
		assert.equal(plainText("Call `__init__` first, not __this__."), "Call __init__ first, not this.");
	});

	it("nested quotes lose every marker; the last line may be an empty quote line", () => {
		const parts = messageParts("reply 🚀\n\n> outer 👩🏽‍💻\n> > inner 🧪\n>");
		assert.deepEqual(shapes(parts), [
			{ kind: "text", text: "reply 🚀", at: 0 },
			{ kind: "quote", text: "outer 👩🏽‍💻\n> inner 🧪" },
		]);
		assert.equal(plainText(parts[1]!.text), "outer 👩🏽‍💻 inner 🧪");
		assert.equal(plainText(messageParts("> outer\n> > inner\n> > > deepest")[0]!.text), "outer inner deepest");
	});
});

// Astra, the c6fedb0e8 recheck: a link whose label is a code span showed its Markdown once code spans were kept.
describe("a link in quoted Markdown", () => {
	it("shows its label, a code span in it verbatim", () => {
		assert.equal(plainText("See [`readFile`](https://example.org/api)."), "See readFile.");
		assert.equal(plainText("Call [`__init__` first](https://example.org)."), "Call __init__ first.");
	});

	it("keeps emphasis around a link from showing; a code span's words stay as written", () => {
		assert.equal(plainText("**[the docs](https://example.org)** and `x_y` here"), "the docs and x_y here");
	});

	it("keeps a link written inside a code span as code", () => {
		assert.equal(plainText("Write `[a](b)` for a link."), "Write [a](b) for a link.");
	});

	it("brings every span back in its place, past thirty of them", () => {
		const words = Array.from({ length: 40 }, (_, i) => `w_${i}_`);
		assert.equal(plainText(words.map((word) => `\`${word}\``).join(" ")), words.join(" "));
	});
});

// The security review before the release: a backtracking regex took minutes over a quote of `[` and a few kilobytes of
// code spans, freezing every page that showed the message; single emphasis that never closed took quadratic time.
describe("quoted Markdown a person wrote to stall the page", () => {
	it("reads a label of code spans that never closes, and emphasis that never closes, in one pass", () => {
		assert.equal(plainText(`[${"`a".repeat(100_000)}`), `[${"a".repeat(100_000)}`, "each pair of runs a span");
		const ticks = `[${"``a`".repeat(100_000)}`;
		assert.equal(plainText(ticks).slice(0, 6), "[``aaa", "each run of three closes the next");
		const openers = " _a".repeat(100_000);
		assert.equal(plainText(openers), openers.trim());
		const brackets = `${"[".repeat(100_000)}a](b`;
		assert.equal(plainText(brackets), brackets);
	});

	it("closes a code span only with a run of backticks as long as its opener", () => {
		assert.equal(plainText("a `` b"), "a `` b");
		assert.equal(plainText("`a``b`"), "a``b");
		assert.equal(plainText("``a ` b``"), "a ` b");
		assert.equal(plainText("[``x`](y)"), "[``x`](y)");
	});
});

// Astra, the e1f48cbfd recheck: code spans set aside as reserved characters collided with the same characters in the
// text. Nothing in the text is mapped now.
describe("quoted text with any characters", () => {
	it("keeps U+FDD0 and U+FDD1 in the text, beside a link around a code span", () => {
		assert.equal(plainText("Literal \uFDD0\uFDD1; see [`readFile`](doc)."), "Literal \uFDD0\uFDD1; see readFile.");
	});

	it("keeps the whole U+FDD0 to U+FDEF range in text without code spans", () => {
		const range = Array.from({ length: 32 }, (_, i) => String.fromCharCode(0xfdd0 + i)).join("");
		assert.equal(plainText(`Before ${range} after`), `Before ${range} after`);
	});
});
