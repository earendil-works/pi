// An override kind at a place (`override-state.ts`): in effect here, from above, or none, only ever a row the reader is
// let in on (one they only manage keeps its management: Use the one above again on the one here); the one in effect
// from above as what a make here starts from (never a hidden one: a quiet place starts from the kind's defaults); the
// hidden ones with Show for a Hide holder; Override here by `makes`; Use the one above again only for one here that
// isn't fixed, with Move; what applies once the one here goes; the one in effect alone (`inEffectOf`), the same rule.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName, ThingListRow } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { inEffectOf, overrideStateOf } from "@earendil-works/pi-roam/v1/web";

const DEFAULTS = ids.kind("pi.sessions.defaults");
const DOCUMENT = ids.kind("pi.markdown-documents.document");

/** A row of the place's things list: `from` null lives here. */
function row(thing: string, from: string | null, extra: Partial<ThingListRow> = {}, kind: KindName = DEFAULTS) {
	return {
		thing: ids.thing(thing),
		kind,
		implements: ids.kind(""),
		name: thing,
		view: null,
		from: from === null ? null : ids.workspace(from),
		level: 0,
		hidden: false,
		available: true,
		letIn: true,
		fixed: false,
		kept: null,
		blocked: null,
		shares: false,
		ticks: [],
		places: true,
		...extra,
	} satisfies ThingListRow;
}

const ALL = { move: true, hide: true };
const NONE = { move: false, hide: false };

describe("an override kind at a place", () => {
	const pi = row("d-pi", "pi", { fixed: true });
	const webshop = row("d-webshop", "webshop");
	const here = row("d-here", null);

	it("from above: the nearest shown applies, read only; Override here prefilled from it", () => {
		const state = overrideStateOf([pi, row("n", "pi", {}, DOCUMENT), webshop], DEFAULTS, [DEFAULTS], ALL);
		assert.equal(state.inEffect, webshop);
		assert.equal(state.here, false);
		assert.equal(state.overrides, webshop.thing);
		assert.equal(state.changeHere, true);
		assert.equal(state.useAbove, false);
		assert.equal(state.after, webshop);
	});

	it("here: it applies, editable; Use the one above again names what applies after", () => {
		const state = overrideStateOf([pi, webshop, here], DEFAULTS, [], ALL);
		assert.equal(state.inEffect, here);
		assert.equal(state.here, true);
		assert.equal(state.changeHere, false);
		assert.equal(state.useAbove, true);
		assert.equal(state.after, webshop);
		assert.equal(state.overrides, undefined, "one here: no make here to start");
	});

	it("Use the one above again: not on a fixed one, not without Move", () => {
		assert.equal(overrideStateOf([pi, { ...here, fixed: true }], DEFAULTS, [], ALL).useAbove, false);
		assert.equal(overrideStateOf([pi, here], DEFAULTS, [], NONE).useAbove, false);
	});

	it("Use the one above again and Show: not where the reader lacks the rung the kind asks here (`places`)", () => {
		const unplaced = { places: false };
		const mine = overrideStateOf([pi, row("d-here", null, unplaced)], DEFAULTS, [], ALL);
		assert.equal(mine.useAbove, false, "no Use the one above again");
		const hidden = overrideStateOf([row("d-pi", "pi", { hidden: true, ...unplaced })], DEFAULTS, [], ALL);
		assert.equal(hidden.show, false, "no Show");
		assert.equal(overrideStateOf([row("d-pi", "pi", { hidden: true })], DEFAULTS, [], ALL).show, true);
	});

	it("a quiet place: none in effect, the hidden ones from above with Show, nothing to start from", () => {
		const hidden = [
			{ ...pi, hidden: true },
			{ ...webshop, hidden: true },
		];
		const state = overrideStateOf(hidden, DEFAULTS, [DEFAULTS], ALL);
		assert.equal(state.inEffect, undefined);
		assert.deepEqual(state.hiddenAbove, hidden);
		assert.equal(state.overrides, undefined, "a hidden one is never read for a prefill");
		assert.equal(state.changeHere, true);
		assert.equal(state.show, true);
		assert.equal(state.after, undefined);
	});

	it("one brought back (Show): the nearest shown applies and prefills; a hidden nearer one stays hidden", () => {
		const state = overrideStateOf([pi, { ...webshop, hidden: true }], DEFAULTS, [DEFAULTS], ALL);
		assert.equal(state.inEffect, pi);
		assert.deepEqual(state.hiddenAbove, [{ ...webshop, hidden: true }]);
		assert.equal(state.overrides, pi.thing);
	});

	it("one here over hidden ones: after it goes none applies", () => {
		const state = overrideStateOf([{ ...pi, hidden: true }, here], DEFAULTS, [], ALL);
		assert.equal(state.after, undefined);
		assert.equal(state.hiddenAbove.length, 1);
	});

	it("one here the reader only manages: the readable one from above applies; the one here keeps Use the one above again", () => {
		const bare = row("d-bare", null, { letIn: false });
		const state = overrideStateOf([pi, webshop, bare], DEFAULTS, [], ALL);
		assert.equal(state.inEffect, webshop, "a managed row is never the one in effect");
		assert.equal(state.here, false);
		assert.equal(state.mine, bare);
		assert.equal(state.useAbove, true);
		assert.equal(state.changeHere, false, "one is here already");
		assert.equal(state.after, webshop);
	});

	it("one from above the reader only manages: the nearest readable one applies, prefills and follows", () => {
		const bare = row("d-bare", "webshop", { letIn: false });
		const state = overrideStateOf([pi, bare], DEFAULTS, [DEFAULTS], ALL);
		assert.equal(state.inEffect, pi);
		assert.equal(state.overrides, pi.thing);
		assert.equal(state.after, pi);
		const alone = overrideStateOf([bare], DEFAULTS, [DEFAULTS], ALL);
		assert.equal(alone.inEffect, undefined);
		assert.equal(alone.overrides, undefined, "nothing readable: the kind's defaults");
	});

	it("none anywhere: none in effect, nothing to start from; Override here only with the kind in makes", () => {
		const state = overrideStateOf([], DEFAULTS, [DEFAULTS], NONE);
		assert.equal(state.inEffect, undefined);
		assert.equal(state.overrides, undefined);
		assert.equal(state.changeHere, true);
		assert.equal(state.show, false);
		assert.equal(overrideStateOf([], DEFAULTS, [], NONE).changeHere, false);
	});

	it("the one in effect alone (`inEffectOf`): the same row, of the kind asked among others", () => {
		const document = row("n", "webshop", {}, DOCUMENT);
		const rows = [pi, { ...webshop, hidden: true }, document, row("d-bare", null, { letIn: false })];
		assert.equal(inEffectOf(rows, DEFAULTS), pi, "nearest shown, let in");
		assert.equal(inEffectOf(rows, DEFAULTS), overrideStateOf(rows, DEFAULTS, [], NONE).inEffect);
		assert.equal(inEffectOf([{ ...pi, hidden: true }], DEFAULTS), undefined);
	});
});
