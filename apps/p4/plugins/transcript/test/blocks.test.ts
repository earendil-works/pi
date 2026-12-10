// Markdown by block (`blocks.ts`): a committed text's blocks; a streaming text lexes each settled block once (the
// settled blocks keep their objects) and only the open last block per update; a text that doesn't continue starts over.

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
			first ??= blocks.length > 1 ? blocks[0] : undefined;
		}
		blocks = streaming.update(text);
		assert.equal(blocks.length, 50);
		assert.equal(blocks[0], first, "the first block is the same object");
		// Each update lexes the open block (and what arrived), never the settled ones again: about the text once, plus
		// one paragraph per update, far below a whole lex per update.
		const updates = Math.ceil(text.length / 7);
		assert.ok(lexed < text.length + updates * 60, `lexed ${lexed} characters`);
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
