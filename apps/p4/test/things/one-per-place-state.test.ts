// A one-per-place kind at a place (`one-per-place-state.ts`): the one here, the ones from above shown here in path order
// and the hidden ones apart, Add one here only with none here and the kind in `makes`, Remove only on one here that
// isn't fixed and with Move, Hide and Show with Hide; other kinds' rows left out.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName, ThingListRow } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { onePerPlaceStateOf } from "../../src/things/one-per-place-state.ts";

const RULES = ids.kind("pi.prompt.instructions");
const NOTES = ids.kind("pi.notes.notes");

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

/** Neither Move nor Hide. */
const NONE = { move: false, hide: false };

/** Move and Hide. */
const BOTH = { move: true, hide: true };

describe("a one-per-place kind at a place", () => {
	const pi = row("r-pi", "pi");
	const team = row("r-team", "team");
	const project = row("r-p", "p", true);
	const here = row("r-here", null);

	it("none anywhere: Add one here with the kind in makes, else nothing", () => {
		assert.deepEqual(onePerPlaceStateOf([row("n", "pi", false, NOTES)], RULES, [RULES], NONE), {
			here: undefined,
			above: [],
			hiddenAbove: [],
			add: true,
			remove: false,
			hide: false,
		});
		assert.equal(onePerPlaceStateOf([], RULES, [], NONE).add, false);
	});

	it("one here and two above: the ones above in path order, the one here last and removable with Move", () => {
		const state = onePerPlaceStateOf([pi, team, here], RULES, [RULES], BOTH);
		assert.deepEqual(state, { here, above: [pi, team], hiddenAbove: [], add: false, remove: true, hide: true });
		assert.equal(onePerPlaceStateOf([pi, team, here], RULES, [RULES], NONE).remove, false);
	});

	it("one above hidden here: apart, with Show for a Hide holder", () => {
		const state = onePerPlaceStateOf([pi, project], RULES, [RULES], BOTH);
		assert.deepEqual([state.above, state.hiddenAbove, state.hide, state.add], [[pi], [project], true, true]);
	});

	it("a fixed one here is never removed", () => {
		const fixed = { ...here, fixed: true };
		assert.equal(onePerPlaceStateOf([fixed], RULES, [], BOTH).remove, false);
	});
});
