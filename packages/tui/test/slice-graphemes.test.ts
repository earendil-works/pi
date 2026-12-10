import assert from "node:assert";
import { describe, it } from "node:test";
import {
	extractSegments,
	getGraphemeCellRange,
	sliceWithWidth,
	truncateToWidth,
	wrapTextWithAnsi,
} from "../src/utils.ts";

// #9549: slicing splits standalone characters without Intl.Segmenter; clusters must stay intact.
describe("grapheme slicing", () => {
	it("slices box drawing, arrows and CJK by cell", () => {
		const line = "│ a → 中文 ✓ │";
		assert.deepStrictEqual(sliceWithWidth(line, 0, 6, true), { text: "│ a → ", width: 6 });
		assert.deepStrictEqual(sliceWithWidth(line, 6, 4, true), { text: "中文", width: 4 });
		assert.deepStrictEqual(sliceWithWidth(line, 7, 3, true), { text: "文", width: 2 });
		assert.deepStrictEqual(getGraphemeCellRange(line, 7), { start: 6, end: 8 });
	});

	it("keeps clusters that join standalone characters", () => {
		// A ZWJ joins the heart to the preceding emoji; the combining accent joins its base letter.
		const family = "x👨\u200d❤y";
		assert.strictEqual(sliceWithWidth(family, 1, 2, true).text, "👨\u200d❤");
		const accented = "→e\u0301→";
		assert.deepStrictEqual(sliceWithWidth(accented, 1, 1, true), { text: "e\u0301", width: 1 });
		assert.deepStrictEqual(getGraphemeCellRange(accented, 2), { start: 2, end: 3 });
	});

	// #6665: Greek and Cyrillic are standalone, except the Cyrillic combining marks U+0483..U+0489.
	it("slices Greek and Cyrillic by cell and keeps Cyrillic combining marks on their base", () => {
		assert.deepStrictEqual(sliceWithWidth("привет αβγ", 2, 6, true), { text: "ивет α", width: 6 });
		const titlo = "→ж\u0483→";
		assert.deepStrictEqual(sliceWithWidth(titlo, 1, 1, true), { text: "ж\u0483", width: 1 });
		assert.deepStrictEqual(getGraphemeCellRange(titlo, 2), { start: 2, end: 3 });
	});

	// #6665: wrapping, truncation and overlay compositing use the same split as slicing.
	it("wraps, truncates and composites without splitting clusters", () => {
		assert.deepStrictEqual(wrapTextWithAnsi("привет мир", 6), ["привет", "мир"]);
		assert.deepStrictEqual(wrapTextWithAnsi("ае\u0301бвгд", 3), ["ае\u0301б", "вгд"]);
		assert.strictEqual(truncateToWidth("Ελληνικά κείμενο", 8, "…"), "Ελληνικ\x1b[0m…\x1b[0m");
		assert.strictEqual(truncateToWidth("ж\u0483ж\u0483ж\u0483", 2, ""), "ж\u0483ж\u0483\x1b[0m");
		const segments = extractSegments("абв\u0301гдежз", 2, 5, 3, true);
		assert.deepStrictEqual(segments, { before: "аб", beforeWidth: 2, after: "ежз", afterWidth: 3 });
		assert.strictEqual(extractSegments("абв\u0301гд", 3, 4, 2, true).before, "абв\u0301");
	});
});
