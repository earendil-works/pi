// The bridge's wire format (`bridge.ts`), both ways. The safe areas: as the macOS app sends them they pass; another
// version, a negative or unbounded length, a field of the wrong type, an unknown field, a field missing, an empty region
// id, too many regions, `null` and a message of another kind are refused. The page's messages: `rendered` and up to
// `hello` in the bridge's version, `rendered` and up to `MAX_CONTROLS` controls pass; another version, more controls, a
// malformed rectangle and another kind are refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/p3/v1";
import { HostMessage, MAX_CONTROLS, PageMessage, SafeAreas, VERSION } from "../bridge.ts";

/** Safe areas as the macOS app sends them for a 1100 px wide window. */
const AREAS = {
	version: 1,
	insets: { top: 32, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 77, y: 0, width: 1023, height: 32 },
	regions: [{ id: "window-controls", x: 9, y: 9, width: 60, height: 14 }],
} as const;

/** A control's rectangle. */
const RECT = { x: 1030, y: 16, width: 58, height: 16 };

describe("the safe areas the app sends", () => {
	it("pass as the macOS app sends them, alone and in a message", () => {
		assert.equal(checkValue(SafeAreas, AREAS), undefined);
		assert.equal(checkValue(HostMessage, { kind: "safe-areas", safeAreas: AREAS }), undefined);
	});

	it("are refused with another version, lengths no window has, a wrong type, an unknown or missing field, bad regions, or null", () => {
		const refused = [
			{ ...AREAS, version: 2 },
			{ ...AREAS, insets: { ...AREAS.insets, top: -1 } },
			{ ...AREAS, insets: { ...AREAS.insets, top: 1e9 } },
			{ ...AREAS, titlebarArea: { ...AREAS.titlebarArea, width: "wide" } },
			{ ...AREAS, extra: true },
			{ ...AREAS, insets: undefined },
			{ ...AREAS, regions: [{ ...AREAS.regions[0], id: "" }] },
			{ ...AREAS, regions: Array.from({ length: 17 }, () => AREAS.regions[0]) },
			null,
		];
		for (const value of refused) assert.notEqual(checkValue(SafeAreas, value), undefined, JSON.stringify(value));
	});

	it("are refused in a message of another kind", () => {
		assert.notEqual(checkValue(HostMessage, { kind: "navigate", safeAreas: AREAS }), undefined);
	});
});

describe("the page's messages", () => {
	it("pass as hello in the bridge's version, rendered, and up to MAX_CONTROLS controls", () => {
		assert.equal(checkValue(PageMessage, { kind: "hello", version: VERSION }), undefined);
		assert.equal(checkValue(PageMessage, { kind: "rendered" }), undefined);
		const most = Array.from({ length: MAX_CONTROLS }, () => RECT);
		assert.equal(checkValue(PageMessage, { kind: "controls", controls: most }), undefined);
	});

	it("are refused with more controls, a malformed rectangle, another version, or another kind", () => {
		const refused = [
			{ kind: "hello", version: VERSION + 1 },
			{ kind: "controls", controls: Array.from({ length: MAX_CONTROLS + 1 }, () => RECT) },
			{ kind: "controls", controls: [{ ...RECT, x: -1 }] },
			{ kind: "navigate" },
		];
		for (const value of refused) assert.notEqual(checkValue(PageMessage, value), undefined, JSON.stringify(value));
	});
});
