// The tour's step table and its states (`steps.ts`): the tour walks all 16 steps; the next and previous step, Back
// from the step after the first, the thing steps (their thing shown big, then placed in the box); each state by the
// first rule that applies (a fact still read, Done, Set up for a seeded thing, Not yet for a waiting fact, Now for the
// current step, open otherwise); Next waits on a gated step not made yet.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type FactValues, hasBack, nextStep, nextWaits, previousStep, STEPS, stateOf, TOUR_STEPS } from "../steps.ts";

/** Every fact holding. */
const ALL: FactValues = {
	provider: true,
	defaultsModel: true,
	session: true,
	agent: true,
	widget: true,
	project: true,
	instructions: true,
	sessionShared: true,
};

/** Every fact holding but those named false (`no`) or still read (`loading`). */
function facts(no: readonly (keyof FactValues)[] = [], loading: readonly (keyof FactValues)[] = []): FactValues {
	return {
		...ALL,
		...Object.fromEntries(no.map((key) => [key, false])),
		...Object.fromEntries(loading.map((key) => [key, undefined])),
	};
}

const CODING = "provider";

describe("the walk", () => {
	it("walks every step", () => {
		assert.equal(TOUR_STEPS.length, 16);
	});

	it("steps to the next and the previous step", () => {
		assert.equal(nextStep("provider"), "machine");
		assert.equal(nextStep("plugins"), undefined);
		assert.equal(previousStep("places"), "skills");
		assert.equal(previousStep("things"), undefined);
	});

	it("shows Back from the step after the first one: the provider's", () => {
		assert.deepEqual(
			(["things", "provider", "machine"] as const).map((step) => hasBack(step)),
			[false, true, true],
		);
	});

	it("shows the things big before placing them: Global's six own things and the session's agent", () => {
		assert.deepEqual(
			TOUR_STEPS.filter((step) => STEPS[step].thing),
			["provider", "machine", "defaults", "tools", "agents", "skills", "agent"],
		);
	});
});

describe("a step's state", () => {
	it("is loading while its fact is read", () => {
		assert.equal(stateOf("defaults", facts([], ["defaultsModel"]), CODING).kind, "loading");
	});

	it("is Done once its fact holds, also as the current step", () => {
		assert.equal(stateOf("project", facts(), "project").kind, "done");
		assert.equal(stateOf("provider", facts(), CODING).kind, "done");
		assert.equal(stateOf("places", facts(), CODING).kind, "done");
	});

	it("is Set up for a thing a first start made", () => {
		assert.equal(stateOf("tools", facts(), CODING).kind, "set-up");
	});

	it("is, for share, its session's: Done once shared, Not yet without the session", () => {
		assert.equal(stateOf("share", facts(), CODING).kind, "done");
		assert.deepEqual(stateOf("share", facts(["session", "sessionShared"]), CODING), {
			kind: "not-yet",
			why: { kind: "waits", on: "session" },
		});
	});

	it("is Not yet while what its fact waits for isn't there", () => {
		assert.deepEqual(stateOf("agent", facts(["session", "agent"]), "agent"), {
			kind: "not-yet",
			why: { kind: "waits", on: "session" },
		});
		assert.deepEqual(stateOf("instructions", facts(["project", "instructions"]), CODING), {
			kind: "not-yet",
			why: { kind: "waits", on: "project" },
		});
	});

	it("makes the session without a model provider: its step waits for nothing", () => {
		assert.equal(stateOf("session", facts(["provider", "session"]), "session").kind, "now");
	});

	it("is Now as the current step, open as any other", () => {
		assert.equal(stateOf("make", facts(["widget"]), "make").kind, "now");
		assert.equal(stateOf("make", facts(["widget"]), CODING).kind, "open");
	});
});

describe("Next", () => {
	it("waits on a gated step whose fact isn't made, never once done", () => {
		assert.equal(nextWaits("defaults", { kind: "now" }), true);
		assert.equal(nextWaits("defaults", { kind: "done" }), false);
		assert.equal(nextWaits("make", { kind: "now" }), false);
		assert.equal(nextWaits("instructions", { kind: "not-yet", why: { kind: "waits", on: "project" } }), false);
	});
});
