// A conversation's model choice as the pickers show it (`model-choice.ts`, Ramiz's rules): a pick shows over the saved
// choices it was made over and goes once the saved choice moves on (taken, or changed from outside); a model pick
// keeps the thinking level, a level pick keeps the model, a level without a model sets nothing. The hook's wiring (a
// pick shown at once, the rollback with a named notice) is pinned in the page (`composer.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ModelChoice, ModelProviderV1 } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type Pending, pickedChoice, shownPick } from "../model-choice.ts";

const A: ModelChoice = { provider: ids.thing("p", ModelProviderV1), model: ids.model("a"), thinking: "medium" };
const B: ModelChoice = { provider: ids.thing("p", ModelProviderV1), model: ids.model("b"), thinking: "medium" };
const ENTRY = {
	provider: ids.thing("p", ModelProviderV1),
	providerName: "Provider",
	model: {
		model: ids.model("b"),
		name: "B",
		reasoning: true,
		contextWindow: 1000,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	},
};

describe("the pick shown", () => {
	it("shows over the choices it was made over, and goes once the saved choice moves on", () => {
		const pending: Pending = { choice: B, over: [A] };
		assert.equal(shownPick(pending, { ...A }), pending, "the saved choice is still the one it was made over");
		assert.equal(shownPick(pending, B), undefined, "taken");
		assert.equal(shownPick(pending, { ...A, thinking: "high" }), undefined, "changed from outside");
		assert.equal(shownPick(undefined, A), undefined);
	});

	it("shows over the agent's default (null) when it was made over it", () => {
		assert.ok(shownPick({ choice: A, over: [null] }, null) !== undefined);
		assert.equal(shownPick({ choice: A, over: [null] }, undefined), undefined);
	});
});

describe("what a pick sets", () => {
	it("a model keeps the thinking level, medium without a choice", () => {
		assert.deepEqual(pickedChoice({ ...A, thinking: "high" }, { kind: "model", entry: ENTRY }), {
			provider: ids.thing("p", ModelProviderV1),
			model: ids.model("b"),
			thinking: "high",
		});
		assert.deepEqual(pickedChoice(null, { kind: "model", entry: ENTRY }), B);
	});

	it("a level keeps the model; without a model it sets nothing", () => {
		assert.deepEqual(pickedChoice(A, { kind: "thinking", level: "low" }), { ...A, thinking: "low" });
		assert.equal(pickedChoice(null, { kind: "thinking", level: "low" }), undefined);
	});
});
