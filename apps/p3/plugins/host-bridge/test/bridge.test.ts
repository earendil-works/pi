// The bridge's wire format (`bridge.ts`), both ways. The safe areas: as the macOS app sends them they pass, alone, in
// `window.piHost` and in a message, a change or a `show`, each with its number; another version, a negative or
// unbounded length, a field of the wrong type, an unknown field, a field missing, an empty region id, too many regions,
// `null` and a message of another kind are refused, as is a number that is negative, fractional, beyond 2^53 - 1 or
// missing. The page's messages: `hello` in the bridge's version, `ready` in it with a number, and up to `MAX_CONTROLS`
// controls with a number pass; another version, a missing or bad number, more controls, a malformed rectangle and
// another kind are refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/p3/v1";
import { HostMessage, HostValues, MAX_CONTROLS, PageMessage, SafeAreas, VERSION } from "../bridge.ts";

/** Safe areas as the macOS app sends them for a 1100 px wide window. */
const AREAS = {
	version: 1,
	insets: { top: 32, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 77, y: 0, width: 1023, height: 32 },
	regions: [{ id: "window-controls", x: 9, y: 9, width: 60, height: 14 }],
} as const;

/** A control's rectangle. */
const RECT = { x: 1030, y: 16, width: 58, height: 16 };

/** Numbers no message may carry. */
const BAD_NUMBERS = [-1, 1.5, 2 ** 53, "1", undefined];

describe("the safe areas the app sends", () => {
	it("pass as the macOS app sends them, alone, in window.piHost and in a message, with their number", () => {
		assert.equal(checkValue(SafeAreas, AREAS), undefined);
		assert.equal(checkValue(HostValues, { safeAreas: AREAS, sequence: 1 }), undefined);
		assert.equal(checkValue(HostMessage, { kind: "safe-areas", sequence: 2, safeAreas: AREAS }), undefined);
		assert.equal(checkValue(HostMessage, { kind: "show", sequence: 3, safeAreas: AREAS }), undefined);
		assert.equal(
			checkValue(HostMessage, { kind: "safe-areas", sequence: Number.MAX_SAFE_INTEGER, safeAreas: AREAS }),
			undefined,
		);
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

	it("are refused in a message of another kind, or with a bad number", () => {
		assert.notEqual(checkValue(HostMessage, { kind: "navigate", sequence: 1, safeAreas: AREAS }), undefined);
		for (const sequence of BAD_NUMBERS) {
			assert.notEqual(checkValue(HostMessage, { kind: "safe-areas", sequence, safeAreas: AREAS }), undefined);
			assert.notEqual(checkValue(HostMessage, { kind: "show", sequence, safeAreas: AREAS }), undefined);
			assert.notEqual(checkValue(HostValues, { safeAreas: AREAS, sequence }), undefined, String(sequence));
		}
	});
});

describe("the page's messages", () => {
	it("pass as hello in the bridge's version, ready in it with a number, and up to MAX_CONTROLS controls with one", () => {
		assert.equal(checkValue(PageMessage, { kind: "hello", version: VERSION }), undefined);
		assert.equal(checkValue(PageMessage, { kind: "ready", version: VERSION, sequence: 3 }), undefined);
		const most = Array.from({ length: MAX_CONTROLS }, () => RECT);
		assert.equal(checkValue(PageMessage, { kind: "controls", sequence: 3, controls: most }), undefined);
	});

	it("are refused with another version, a missing or bad number, more controls, a malformed rectangle, or another kind", () => {
		const refused = [
			{ kind: "hello", version: VERSION + 1 },
			{ kind: "ready", version: VERSION + 1, sequence: 1 },
			{ kind: "ready", sequence: 1 },
			...BAD_NUMBERS.map((sequence) => ({ kind: "ready", version: VERSION, sequence })),
			...BAD_NUMBERS.map((sequence) => ({ kind: "controls", sequence, controls: [] })),
			{ kind: "controls", sequence: 1, controls: Array.from({ length: MAX_CONTROLS + 1 }, () => RECT) },
			{ kind: "controls", sequence: 1, controls: [{ ...RECT, x: -1 }] },
			{ kind: "navigate" },
		];
		for (const value of refused) assert.notEqual(checkValue(PageMessage, value), undefined, JSON.stringify(value));
	});
});
