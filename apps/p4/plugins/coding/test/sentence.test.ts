// A message with parts among its words (`sentence.ts`): cut at its marks in the order its language put them, its own
// words between them, no empty words.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MARKS, piecesOf } from "../sentence.ts";

/** A message of two values, as a language orders them. */
const workOnIn = {
	en: (place: string, folder: string) => `Work on ${place} in ${folder}`,
	ja: (place: string, folder: string) => `${place}で${folder}を使って作業`,
	reversed: (place: string, folder: string) => `${folder}: ${place}`,
};

describe("a message cut at its marks", () => {
	it("keeps the words around each part, in the English order", () => {
		assert.deepEqual(piecesOf(workOnIn.en(MARKS[0], MARKS[1])), [
			{ kind: "words", text: "Work on " },
			{ kind: "part", index: 0 },
			{ kind: "words", text: " in " },
			{ kind: "part", index: 1 },
		]);
	});

	it("starts with a part and ends with words where the language puts them so, no empty words", () => {
		assert.deepEqual(piecesOf(workOnIn.ja(MARKS[0], MARKS[1])), [
			{ kind: "part", index: 0 },
			{ kind: "words", text: "で" },
			{ kind: "part", index: 1 },
			{ kind: "words", text: "を使って作業" },
		]);
	});

	it("names each part by its value, whatever order the language gives them", () => {
		assert.deepEqual(piecesOf(workOnIn.reversed(MARKS[0], MARKS[1])), [
			{ kind: "part", index: 1 },
			{ kind: "words", text: ": " },
			{ kind: "part", index: 0 },
		]);
	});
});
