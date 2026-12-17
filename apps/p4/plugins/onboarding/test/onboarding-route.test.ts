// The onboarding app's piece (`onboarding-route.ts`): none is the first screen, a track alone or a track and a step a
// walk; each value formats back to the segments it parses from; anything else (an unknown track or step, a segment too
// many) is malformed, so the host falls back to the first screen.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type OnboardingPiece, onboardingRoute, START } from "../onboarding-route.ts";

describe("the onboarding app's route", () => {
	it("round trips every piece it reads", () => {
		const pieces: readonly [readonly string[], OnboardingPiece][] = [
			[[], START],
			[["craft"], { kind: "walk", track: "craft", step: undefined }],
			[["coding", "project"], { kind: "walk", track: "coding", step: "project" }],
		];
		for (const [segments, value] of pieces) {
			assert.deepEqual(onboardingRoute.parse(segments), { value, inner: [] }, segments.join("/"));
			assert.deepEqual(onboardingRoute.format(value), segments, segments.join("/"));
		}
	});

	it("reads an unknown track or step and a segment too many as malformed", () => {
		for (const segments of [
			["light"],
			["coding", "nowhere"],
			["coding", "logo", "more"],
			["craft", "~show", "agent"],
			["~show", "agent"],
			["provider"],
		])
			assert.equal(onboardingRoute.parse(segments), undefined, segments.join("/"));
	});
});
