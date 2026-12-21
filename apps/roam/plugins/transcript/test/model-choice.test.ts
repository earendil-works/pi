// A conversation's model choice as the composer's picker shows it (`model-choice.ts`, Ramiz's rules): a pick shows over
// the saved choices it was made over and goes once the saved choice moves on (taken, or changed from outside); a
// refused pick is named as a level when it only changed the level of the shown model. The hook's wiring (a pick shown
// at once, the rollback with a named notice) is pinned in the page (`composer.test.ts`); what a pick sets is the
// picker's (`providers/test/model-picker.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ModelProviderV2 } from "@earendil-works/pi-roam/v1/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { levelPicked, type Pending, shownPick } from "../model-choice.ts";

const A: ModelChoice = { provider: ids.thing("p", ModelProviderV2), model: ids.model("a"), thinking: "medium" };
const B: ModelChoice = { provider: ids.thing("p", ModelProviderV2), model: ids.model("b"), thinking: "medium" };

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

describe("what a pick names when refused", () => {
	it("another level for the shown model is a level pick; another model, or none shown, a model pick", () => {
		assert.equal(levelPicked(A, { ...A, thinking: "low" }), true, "a level for the shown model is a level pick");
		assert.equal(levelPicked(A, { ...A }), false, "the same choice is no level pick");
		assert.equal(levelPicked(A, B), false);
		assert.equal(levelPicked(A, { ...A, provider: ids.thing("q", ModelProviderV2) }), false);
		assert.equal(levelPicked(null, A), false);
	});
});
