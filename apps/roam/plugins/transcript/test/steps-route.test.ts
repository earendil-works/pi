// The steps view's piece of the address (`steps-route.ts`): `<conversation>/<run>[/<step>]` parsed into the run and
// its opened step and formatted back; no segments the view without a run; a conversation not a conversation's key, an
// empty run or step, or a segment past the step refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { stepsRoute } from "../steps-route.ts";

describe("the steps view's piece", () => {
	it("parses a run and its opened step, and formats them back", () => {
		const conversation = ids.conversation("3");
		for (const segments of [
			["3", "call-1"],
			["3", "call-1", "t:1700"],
		]) {
			const parsed = stepsRoute.parse(segments);
			assert.deepEqual(parsed?.inner, []);
			assert.deepEqual(stepsRoute.format(parsed?.value), segments);
		}
		assert.deepEqual(stepsRoute.parse(["3", "call-1", "call-2"])?.value, {
			conversation,
			run: "call-1",
			step: "call-2",
		});
	});

	it("no segments: the view without a run", () => {
		assert.deepEqual(stepsRoute.parse([]), { value: undefined, inner: [] });
		assert.deepEqual(stepsRoute.format(undefined), []);
	});

	it("refuses a conversation that is no conversation's key, an empty run or step, and a segment past the step", () => {
		for (const segments of [
			["x", "call-1"],
			["0", "call-1"],
			["3"],
			["3", ""],
			["3", "call-1", ""],
			["3", "a", "b", "c"],
		])
			assert.equal(stepsRoute.parse(segments), undefined, segments.join("/"));
	});
});
