// The tour's step table and its states (`steps.ts`): the tour walks all 12 steps; the next and previous step, Back
// from the step after the first, the thing steps (their thing shown big, then placed in the box); each state by the
// first rule that applies (a fact still read, Done, Set up for a seeded thing, Not yet for a waiting fact, Now for the
// current step, open otherwise); the walk a wizard: Next waiting for the step's gate, a step past a gate that doesn't
// hold going back to it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	blockedBefore,
	type FactValues,
	hasBack,
	nextStep,
	nextWaits,
	previousStep,
	STEPS,
	stateOf,
	TOUR_STEPS,
} from "../steps.ts";

/** Every fact holding. */
const ALL: FactValues = {
	provider: true,
	defaultsModel: true,
	session: true,
	agent: true,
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
		assert.equal(TOUR_STEPS.length, 12);
	});

	it("steps to the next and the previous step", () => {
		assert.equal(nextStep("provider"), "machine");
		assert.equal(nextStep("anywhere"), undefined);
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
		assert.equal(stateOf("agent", facts(), "agent").kind, "done");
		assert.equal(stateOf("provider", facts(), CODING).kind, "done");
		assert.equal(stateOf("places", facts(), CODING).kind, "done");
	});

	it("is Set up for a thing a first start made", () => {
		assert.equal(stateOf("tools", facts(), CODING).kind, "set-up");
	});

	it("is Not yet while what its fact waits for isn't there", () => {
		assert.deepEqual(stateOf("agent", facts(["session", "agent"]), "agent"), {
			kind: "not-yet",
			why: { kind: "waits", on: "session" },
		});
		assert.deepEqual(stateOf("anywhere", facts(["session"]), CODING), {
			kind: "not-yet",
			why: { kind: "waits", on: "session" },
		});
	});

	it("makes the session without a model provider: its step waits for nothing", () => {
		assert.equal(stateOf("session", facts(["provider", "session"]), "session").kind, "now");
	});

	it("is Now as the current step, open as any other", () => {
		assert.equal(stateOf("make", facts(), "make").kind, "now");
		assert.equal(stateOf("make", facts(), CODING).kind, "open");
	});
});

describe("the wizard", () => {
	it("keeps Next waiting on a gated step until its facts hold, or while they are read", () => {
		assert.equal(nextWaits("provider", facts(["provider"])), true);
		assert.equal(nextWaits("provider", facts(["defaultsModel"])), true, "a provider and no model");
		assert.equal(nextWaits("provider", facts([], ["provider"])), true, "still read");
		assert.equal(nextWaits("provider", facts()), false);
		assert.equal(nextWaits("session", facts(["session"])), true);
		assert.equal(nextWaits("agent", facts(["agent"])), true);
		assert.equal(nextWaits("tools", facts(["provider", "defaultsModel", "session", "agent"])), false, "no gate");
	});

	it("sends a step past a gate that doesn't hold back to the first such step", () => {
		assert.equal(blockedBefore("tools", facts(["defaultsModel"])), "provider");
		assert.equal(blockedBefore("make", facts(["session", "agent"])), "session");
		assert.equal(blockedBefore("make", facts(["agent"])), "agent");
		assert.equal(blockedBefore("provider", facts(["provider"])), undefined, "the gated step itself stays");
		assert.equal(blockedBefore("anywhere", facts()), undefined);
	});

	it("waits while an earlier gate's facts are read", () => {
		assert.equal(blockedBefore("make", facts(["session"], ["provider"])), undefined);
	});
});
