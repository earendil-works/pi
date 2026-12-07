// A one-per-place kind at a place (`one-per-place-state.ts`): the one here, the ones from above (shown and hidden,
// nearest last), Add one here only with none here and the kind in `makes`; other kinds' rows left out.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName, ThingListRow } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { onePerPlaceStateOf } from "../one-per-place-state.ts";

const RULES = ids.kind("p4.prompt.instructions");
const NOTES = ids.kind("p4.notes.notes");

/** A row of the place's things list: `from` null lives here. */
function row(thing: string, from: string | null, hidden = false, kind: KindName = RULES): ThingListRow {
	return {
		thing: ids.thing(thing),
		kind,
		implements: ids.kind(""),
		name: thing,
		view: null,
		from: from === null ? null : ids.workspace(from),
		level: 0,
		hidden,
		available: true,
		letIn: true,
		fixed: false,
		shares: false,
		ticks: [],
	};
}

describe("a one-per-place kind at a place", () => {
	const pi = row("r-pi", "pi");
	const project = row("r-p", "p", true);
	const here = row("r-here", null);

	it("none here: Add one here with the kind in makes; the ones above listed, hidden ones too", () => {
		const state = onePerPlaceStateOf([pi, row("n", "pi", false, NOTES), project], RULES, [RULES]);
		assert.deepEqual(state, { here: undefined, above: [pi, project], add: true });
		assert.equal(onePerPlaceStateOf([pi], RULES, []).add, false);
	});

	it("one here: no Add; the ones above still listed (they add up)", () => {
		assert.deepEqual(onePerPlaceStateOf([pi, here], RULES, [RULES]), { here, above: [pi], add: false });
	});
});
