// When Show me around is offered (`show-around-window.ts`): from the onboarding's start (or before it is stamped) until
// 48 hours later, and never once a track is finished.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs } from "@earendil-works/p4/v1";
import type { TrackProgress } from "../contract.ts";
import { SHOW_AROUND_FOR, showsAround } from "../show-around-window.ts";

const START = 1_700_000_000_000 as EpochMs;
const HOUR = 60 * 60 * 1000;
const begun: TrackProgress = { track: "coding", workspace: null, step: "tools", finished: false };
const finished: TrackProgress = { ...begun, step: "anywhere", finished: true };

describe("Show me around's window", () => {
	it("lasts 48 hours from the onboarding's start", () => {
		assert.equal(SHOW_AROUND_FOR, 48 * HOUR);
		assert.equal(showsAround([], START, START), true);
		assert.equal(showsAround([begun], START, START + 47 * HOUR), true);
		assert.equal(showsAround([], START, START + 48 * HOUR), false);
		assert.equal(showsAround([begun], START, START + 30 * 24 * HOUR), false);
	});

	it("is offered while the start isn't stamped yet", () => {
		assert.equal(showsAround([], null, START), true);
	});

	it("closes once the tour is finished, inside the 48 hours too", () => {
		assert.equal(showsAround([finished], START, START + HOUR), false);
		assert.equal(showsAround([finished], null, START), false);
	});
});
