// The tour's step table and its states (`steps.ts`): the coding track walks all 17 steps, the craft track the 6 screens
// of spec §4.2; the next and previous step, a step corrected into a track, Back from the step after the provider's, the
// thing steps (their thing shown big, then placed in the box); each state by the first rule that applies
// in its track (a fact still read, Done, Set up for a seeded thing, Not yet for a waiting fact, Now for the current
// step, open otherwise), the craft track's share its session's; Next waits only in the coding track, on a gated step
// not made yet.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type FactValues,
	hasBack,
	nextStep,
	nextWaits,
	previousStep,
	STEPS,
	type Standing,
	stateOf,
	stepIn,
	trackSteps,
} from "../steps.ts";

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

const CODING: Standing = { track: "coding", step: "provider" };

describe("the walk", () => {
	it("walks every step in the coding track and the seven screens of the craft track", () => {
		assert.equal(trackSteps("coding").length, 18);
		assert.deepEqual(trackSteps("craft"), ["logo", "things", "provider", "places", "session", "share", "plugins"]);
	});

	it("steps to the next and the previous step the track walks", () => {
		assert.equal(nextStep("coding", "provider"), "machine");
		assert.equal(nextStep("craft", "provider"), "places");
		assert.equal(nextStep("craft", "share"), "plugins");
		assert.equal(nextStep("craft", "plugins"), undefined);
		assert.equal(previousStep("craft", "places"), "provider");
		assert.equal(previousStep("coding", "logo"), undefined);
	});

	it("keeps a step the track walks, else takes the next one it walks", () => {
		assert.equal(stepIn("craft", "session"), "session");
		assert.equal(stepIn("craft", "defaults"), "places");
		assert.equal(stepIn("craft", "make"), "share");
		assert.equal(stepIn("coding", "make"), "make");
	});

	it("shows Back from the step after the first one: the provider's", () => {
		assert.deepEqual(
			(["logo", "things", "provider", "machine"] as const).map((step) => hasBack(step)),
			[false, false, true, true],
		);
		assert.deepEqual(
			trackSteps("craft").map((step) => hasBack(step)),
			[false, false, true, true, true, true, true],
		);
	});

	it("shows the things big before placing them: Global's six own things and the session's agent", () => {
		assert.deepEqual(
			trackSteps("coding").filter((step) => STEPS[step].thing),
			["provider", "machine", "defaults", "tools", "agents", "skills", "agent"],
		);
	});
});

describe("a step's state", () => {
	it("is loading while its fact is read", () => {
		assert.equal(stateOf("defaults", facts([], ["defaultsModel"]), CODING).kind, "loading");
	});

	it("is Done once its fact holds, also as the current step", () => {
		assert.equal(stateOf("project", facts(), { ...CODING, step: "project" }).kind, "done");
		assert.equal(stateOf("provider", facts(), CODING).kind, "done");
		assert.equal(stateOf("places", facts(), CODING).kind, "done");
	});

	it("is Set up for a thing a first start made", () => {
		assert.equal(stateOf("tools", facts(), CODING).kind, "set-up");
	});

	it("is, for share, its session's: Done once shared, Not yet without the session", () => {
		assert.equal(stateOf("share", facts(["sessionShared"]), CODING).kind, "done");
		assert.deepEqual(stateOf("share", facts(["session", "sessionShared"]), CODING), {
			kind: "not-yet",
			why: { kind: "waits", on: "session" },
		});
	});

	it("is Not yet while what its fact waits for isn't there", () => {
		assert.deepEqual(stateOf("agent", facts(["session", "agent"]), { ...CODING, step: "agent" }), {
			kind: "not-yet",
			why: { kind: "waits", on: "session" },
		});
		assert.deepEqual(stateOf("instructions", facts(["project", "instructions"]), CODING), {
			kind: "not-yet",
			why: { kind: "waits", on: "project" },
		});
	});

	it("makes the session without a model provider: its step waits for nothing", () => {
		assert.equal(stateOf("session", facts(["provider", "session"]), { ...CODING, step: "session" }).kind, "now");
	});

	it("is Now as the current step, open as any other", () => {
		assert.equal(stateOf("make", facts(["widget"]), { ...CODING, step: "make" }).kind, "now");
		assert.equal(stateOf("make", facts(["widget"]), CODING).kind, "open");
	});
});

describe("Next", () => {
	it("waits in the coding track on a gated step whose fact isn't made, never in the craft track or once done", () => {
		assert.equal(nextWaits("coding", "defaults", { kind: "now" }), true);
		assert.equal(nextWaits("coding", "defaults", { kind: "done" }), false);
		assert.equal(nextWaits("craft", "session", { kind: "now" }), false);
		assert.equal(nextWaits("coding", "make", { kind: "now" }), false);
		assert.equal(
			nextWaits("coding", "instructions", { kind: "not-yet", why: { kind: "waits", on: "project" } }),
			false,
		);
	});
});
