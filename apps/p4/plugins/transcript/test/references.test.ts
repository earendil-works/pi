// The tags a message carries for its pills: written by `referenceTag`, read back by `parseReference` whatever the names
// hold, found in a message's words by `referenceParts`; anything that is not one of them reads as no reference.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseReference, referenceLabel, referenceParts, referenceTag } from "../references.ts";

describe("reference tags", () => {
	it("writes a self-closing tag with the attributes given, in order, leaving out empty ones", () => {
		assert.equal(
			referenceTag("workspace", { id: "w1", name: "radius", in: "Pi", folder: undefined, empty: "" }),
			'<workspace id="w1" name="radius" in="Pi"/>',
		);
	});

	it("reads back what it wrote, quotes, ampersands and angle brackets in names included", () => {
		const attributes = { id: "s1", title: 'Fix "flaky" <tests> & more' };
		const tag = referenceTag("session", attributes);
		assert.ok(!tag.slice(1, -2).includes(">"), "no > inside the tag");
		assert.deepEqual(parseReference(tag), { kind: "session", attributes });
	});

	it("reads nothing from text that is no reference tag", () => {
		assert.equal(parseReference("<b>"), undefined);
		assert.equal(parseReference('<script src="x"/>'), undefined);
		assert.equal(parseReference('<workspace id="w1">radius</workspace>'), undefined);
		assert.equal(parseReference("plain text"), undefined);
	});
});

describe("reference parts", () => {
	it("splits a message at its reference tags, a tag of another name staying words", () => {
		const tag = referenceTag("workspace", { id: "w1", name: "radius" });
		const parts = referenceParts(`look in ${tag} and <img src="x"/> now`);
		assert.deepEqual(
			parts.map((part) => (part.kind === "text" ? part.text : referenceLabel(part.reference))),
			["look in ", "radius", ' and <img src="x"/> now'],
		);
	});

	it("names a reference by its name, else its title, else its id", () => {
		assert.equal(referenceLabel({ kind: "session", attributes: { id: "s1", title: "Fix it" } }), "Fix it");
		assert.equal(referenceLabel({ kind: "machine", attributes: { id: "m1" } }), "m1");
	});
});
