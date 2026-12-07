import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getGraphemeSegmenter, visibleWidth } from "../src/utils.ts";

describe("framed line width", () => {
	it("measures distinct framed rows without grapheme segmentation", (t) => {
		// Regression for #12869: framed transcripts exceed the whole-line width cache.
		const segment = t.mock.method(getGraphemeSegmenter(), "segment");
		for (let i = 0; i < 1024; i++) {
			assert.equal(visibleWidth(`\x1b[31m│ row ${String(i).padStart(4, "0")} │\x1b[0m`), 12);
		}
		assert.equal(segment.mock.callCount(), 0);
	});

	it("counts every box drawing and block element as one column", () => {
		let blocks = "";
		for (let code = 0x2500; code <= 0x259f; code++) blocks += String.fromCharCode(code);
		assert.equal(visibleWidth(blocks), 160);
		assert.equal(visibleWidth("╭─╮\t█░"), 8);
		assert.equal(visibleWidth("\x1b]8;;https://example.com\x07│link│\x1b]8;;\x07"), 6);
	});

	it("keeps complex graphemes on the Unicode width path", () => {
		assert.equal(visibleWidth("│\u0301│"), 2);
		assert.equal(visibleWidth("─\u093e"), 2);
		assert.equal(visibleWidth("│日本│"), 6);
		assert.equal(visibleWidth("│👩‍💻│"), 4);
		assert.equal(visibleWidth("│❤️│"), 4);
	});
});
