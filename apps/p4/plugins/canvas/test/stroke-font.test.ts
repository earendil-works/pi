// The stroke font (`stroke-font.ts`): every printable ASCII character has strokes or an advance; an accented letter
// draws as its base letter; a character the font lacks draws as a box.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { glyphOf } from "../stroke-font.ts";

describe("the stroke font", () => {
	it("has a glyph for every printable ASCII character, a space with no strokes", () => {
		for (let code = 0x21; code <= 0x7e; code++) {
			const glyph = glyphOf(String.fromCharCode(code));
			assert.ok(glyph.strokes.length > 0 && glyph.advance > 0, String.fromCharCode(code));
		}
		assert.deepEqual(glyphOf(" ").strokes, []);
	});

	it("draws an accented letter as its base letter, and a character it lacks as a box", () => {
		assert.ok(glyphOf("é") === glyphOf("e"));
		assert.equal(glyphOf("Ж").strokes.length, 1);
		assert.ok(glyphOf("Ж") === glyphOf("😀"), "one box for every missing character");
	});
});
