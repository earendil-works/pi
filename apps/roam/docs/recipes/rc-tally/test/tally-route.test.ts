// The tally view's piece: none is the count, `goal` the goal, anything else falls back (the host replaces it).
import assert from "node:assert/strict";
import { it } from "node:test";
import { TallyRoute } from "../tally-route.ts";

it("parses and formats its two modes, and refuses any other piece", () => {
	assert.deepEqual(TallyRoute.parse([]), { value: "count", inner: [] });
	assert.deepEqual(TallyRoute.parse(["goal"]), { value: "goal", inner: [] });
	assert.equal(TallyRoute.parse(["goal", "x"]), undefined);
	assert.deepEqual(TallyRoute.format("goal"), ["goal"]);
	assert.deepEqual(TallyRoute.format("count"), []);
});
