// Markdown by block (`blocks.ts`): a committed text's blocks; a streaming text lexes each settled block once (the
// settled blocks keep their objects) and only the open blocks per update; every update's blocks are a whole lex's,
// also where a block's first line is still being written and in a text with link definitions; a text that doesn't
// continue starts over.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blocksOf, type Lex, lexMarkdown, StreamingBlocks } from "../blocks.ts";

describe("Markdown by block", () => {
	it("cuts a text into its top-level blocks", () => {
		const blocks = blocksOf("# Title\n\nA paragraph.\n\n- one\n- two\n\n```ts\nconst a = 1;\n```\n");
		assert.deepEqual(
			blocks.map(({ token }) => token.type),
			["heading", "paragraph", "list", "code"],
		);
	});

	it("lexes each settled block once while the text streams; the settled ones keep their objects", () => {
		let lexed = 0;
		const counting: Lex = (text) => {
			lexed += text.length;
			return lexMarkdown(text);
		};
		const streaming = new StreamingBlocks(counting);
		const text = Array.from({ length: 50 }, (_, i) => `Paragraph ${i} with some words in it.`).join("\n\n");
		let blocks = streaming.update("");
		let first: unknown;
		for (let end = 1; end <= text.length; end += 7) {
			blocks = streaming.update(text.slice(0, end));
			// With three blocks the first is settled: at most the last two are open.
			first ??= blocks.length > 2 ? blocks[0] : undefined;
		}
		blocks = streaming.update(text);
		assert.equal(blocks.length, 50);
		assert.equal(blocks[0], first, "the first block is the same object");
		// Each update lexes the open blocks (and what arrived), never the settled ones again: about the text once, plus
		// at most two paragraphs per update, far below a whole lex per update.
		const updates = Math.ceil(text.length / 7);
		assert.ok(lexed < text.length + updates * 100, `lexed ${lexed} characters`);
	});

	it("gives a whole lex's blocks at every step, also while a block's first line is being written", () => {
		const texts = [
			// "#" alone is an empty heading; "#12959" continues the paragraph above it.
			"# Title\n\nSee issue\n#12959 for details.\n\nMore text.\n",
			"Run it with\n#!/bin/bash at the top.\n",
			// "+" alone starts a list; "+++ answers" continues the item above it.
			"1. Both\n+++ answers\n\n2. Next\n",
			"- one\n- two\n  - nested\n\nAfter.\n\n> quote\nlazy line\n\n| a | b |\n|---|---|\n| 1 | 2 |\n",
			"Intro\n```ts\nconst a = 1;\n```\nAfter\n\n    indented\n\nEnd\n===\n",
			// A link definition resolves references in the blocks before it, and those after it.
			"See [foo] and [bar].\n\nMore [foo].\n\n[foo]: https://a.example\n\nTail [bar].\n\n[bar]: https://b.example\n",
			"[foo]: https://a.example\n\nSee [foo].\n\nAgain [foo].\n",
		];
		for (const text of texts) {
			const streaming = new StreamingBlocks();
			for (let end = 1; end <= text.length; end++) {
				const prefix = text.slice(0, end);
				assert.deepEqual(
					streaming.update(prefix).map(({ token }) => token),
					blocksOf(prefix).map(({ token }) => token),
					JSON.stringify(prefix),
				);
			}
		}
	});

	it("starts over for a text that doesn't continue the last one", () => {
		const streaming = new StreamingBlocks();
		streaming.update("one\n\ntwo");
		assert.deepEqual(
			streaming.update("other\n\nthing").map(({ raw }) => raw.trim()),
			["other", "thing"],
		);
	});
});
