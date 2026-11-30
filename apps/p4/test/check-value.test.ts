// `checkValue` (`/v1/server`, D165): a value checked against a schema at a plugin's own trust boundary answers
// `undefined` when it has the schema's shape, else its first error with the JSON Pointer path (`/` for the root); a
// schema's compiled validator is kept while the schema lives and goes with it (testing.md rule 7).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { arr, int, obj, opt, str } from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import { collected } from "./until.ts";

const Note = obj({ text: str({ max: 5 }), tags: opt(arr(obj({ name: str(), weight: int() }))) });

describe("checkValue", () => {
	it("answers nothing for a value of the schema's shape", () => {
		assert.equal(checkValue(Note, { text: "milk" }), undefined);
		assert.equal(checkValue(Note, { text: "milk", tags: [{ name: "food", weight: 1 }] }), undefined);
	});

	it("answers the first error with its path: a nested miss its pointer, a miss at the root `/`", () => {
		assert.match(
			checkValue(Note, { text: "milk", tags: [{ name: "food", weight: "heavy" }] })!,
			/^\/tags\/0\/weight: /,
		);
		assert.match(checkValue(Note, { text: "too long" })!, /^\/text: /);
		assert.match(checkValue(Note, 42)!, /^\/: /);
	});

	it("keeps a schema's validator no longer than the schema", async () => {
		const schema = (() => {
			const dropped = obj({ n: int() });
			assert.equal(checkValue(dropped, { n: 1 }), undefined);
			return new WeakRef(dropped);
		})();
		assert.ok(await collected([schema]));
	});
});
