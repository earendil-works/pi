// The board tools' cards (`tool-calls.ts`): the items a call names counted (a draw's or an erase's `items`, a change's
// `changes`), and the board a make made, from its subject (a settled script's call) or its answer (none for a failure).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countOf, madeOf } from "../tool-calls.ts";

describe("a board tool's card", () => {
	it("counts the items a call names", () => {
		assert.equal(countOf({ kind: "object", value: { board: "b", items: [{}, {}, {}] } }), 3);
		assert.equal(countOf({ kind: "object", value: { board: "b", changes: [{}] } }), 1);
		assert.equal(countOf({ kind: "object", value: { board: "b" } }), undefined);
	});

	it("finds a make's board in its subject, else its answer", () => {
		assert.equal(madeOf({ subject: { board: "b1" }, output: '{"board":"b9"}' }), "b1");
		assert.equal(madeOf({ output: '{"board":"b2"}' }), "b2");
		assert.equal(madeOf({ subject: {}, output: "refused" }), undefined);
		assert.equal(madeOf({}), undefined);
	});
});
