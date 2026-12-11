import assert from "node:assert";
import { describe, it } from "node:test";
import { getGraphemeSegmenter, visibleWidth } from "../src/utils.ts";

describe("visibleWidth", () => {
	it("measures styled ASCII without counting escape sequences", () => {
		assert.strictEqual(visibleWidth("\x1b[38;5;4mhello\x1b[39m world"), 11);
		assert.strictEqual(visibleWidth("\x1b]8;;https://example.com\x07link\x1b]8;;\x07"), 4);
		assert.strictEqual(visibleWidth("\x1b]133;A\x1b\\prompt"), 6);
		assert.strictEqual(visibleWidth("\x1b_pi:c\x07cursor"), 6);
	});

	it("counts tabs as three columns in styled text", () => {
		assert.strictEqual(visibleWidth("\x1b[1ma\tb\x1b[22m"), 5);
	});

	it("measures styled non-ASCII text", () => {
		assert.strictEqual(visibleWidth("\x1b[31m日本\x1b[39m ok"), 7);
		assert.strictEqual(visibleWidth("\x1b[31m─→\x1b[39m"), 2);
	});

	it("treats unterminated escape sequences as zero-width control characters", () => {
		assert.strictEqual(visibleWidth("\x1b[31"), 3);
		assert.strictEqual(visibleWidth("a\x1b"), 1);
	});
});

describe("visibleWidth of framed lines", () => {
	it("measures distinct framed rows without grapheme segmentation", (t) => {
		// Regression for #12869: framed transcripts exceed the whole-line width cache.
		const segment = t.mock.method(getGraphemeSegmenter(), "segment");
		for (let i = 0; i < 1024; i++) {
			assert.strictEqual(visibleWidth(`\x1b[31m│ row ${String(i).padStart(4, "0")} │\x1b[0m`), 12);
		}
		assert.strictEqual(segment.mock.callCount(), 0);
	});

	it("measures distinct rows with standalone non-ASCII text without grapheme segmentation", (t) => {
		// #12869: one non-box character (é, →, CJK) must not send the whole line to Intl.Segmenter.
		const segment = t.mock.method(getGraphemeSegmenter(), "segment");
		for (let i = 0; i < 1024; i++) {
			assert.strictEqual(visibleWidth(`\x1b[31m│ café → 日本 ${String(i).padStart(4, "0")} │\x1b[0m`), 20);
		}
		assert.strictEqual(segment.mock.callCount(), 0);
	});

	it("counts every box drawing and block element as one column", () => {
		let blocks = "";
		for (let code = 0x2500; code <= 0x259f; code++) blocks += String.fromCharCode(code);
		assert.strictEqual(visibleWidth(blocks), 160);
		assert.strictEqual(visibleWidth("╭─╮\t█░"), 8);
		assert.strictEqual(visibleWidth("\x1b]8;;https://example.com\x07│link│\x1b]8;;\x07"), 6);
	});

	it("keeps complex graphemes on the Unicode width path", () => {
		assert.strictEqual(visibleWidth("│\u0301│"), 2);
		assert.strictEqual(visibleWidth("─\u093e"), 2);
		assert.strictEqual(visibleWidth("│日本│"), 6);
		assert.strictEqual(visibleWidth("│👩‍💻│"), 4);
		assert.strictEqual(visibleWidth("│❤️│"), 4);
		assert.strictEqual(visibleWidth("café e\u0301 →"), 8);
	});
});
