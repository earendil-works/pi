// The board tools' cards (`tool-calls.ts`): the items a call names counted (a draw's or an erase's `items`, a change's
// `changes`), and the board a call was on, from its `board` argument or a make's answer (none for anything else).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { boardOf, countOf } from "../tool-calls.ts";

describe("a board tool's card", () => {
	it("counts the items a call names", () => {
		assert.equal(countOf({ kind: "object", value: { board: "b", items: [{}, {}, {}] } }), 3);
		assert.equal(countOf({ kind: "object", value: { board: "b", changes: [{}] } }), 1);
		assert.equal(countOf({ kind: "object", value: { board: "b" } }), undefined);
	});

	it("finds the board in the arguments, or a make's answer", () => {
		assert.equal(boardOf({ args: { kind: "object", value: { board: "b1" } }, output: "" }, false), "b1");
		assert.equal(
			boardOf({ args: { kind: "object", value: { name: "Plan" } }, output: '{"board":"b2"}' }, true),
			"b2",
		);
		assert.equal(boardOf({ args: { kind: "object", value: { name: "Plan" } }, output: "refused" }, true), undefined);
	});
});
