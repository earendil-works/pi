// The bridge's wire format (`bridge.ts`), both ways. The safe areas: as the macOS app sends them they pass, alone, and
// in `window.piHost` and a message (a change or a `show`), each with the bridge's version and a number; a version of
// their own (it is the message's), a negative or unbounded length, a field of the wrong type, an unknown field, a field
// missing, an empty region id, too many regions and `null` are refused; so is a message of another kind or version or
// without one, and a number that is negative, fractional, beyond 2^53 - 1 or missing. Whether a value says this
// bridge's version, whatever else it holds. The app's pointer: a point or `null` and its number, in the bridge's
// version, nothing else. The page's messages: `hello` and `bye` in the bridge's version, `ready` in it with a number,
// and an answer about the pointer in it with a number, the number of the pointer it answers and a control's box or
// `null` pass; another version or none, a missing or bad number, a malformed box, a field more, and another kind are
// refused. What Radius adds: a link base in the values (absent passes; empty, too long or not a string is refused),
// `navigate` with a key and the entry (push or replace), the page's `route` and `appearance`, and the rule a route key follows (a plain absolute path of
// the page's own with an optional query: no `//` start, backslash, fragment, control character or dot segment).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/p3/v1";
import { HostMessage, HostValues, inThisVersion, isRouteKey, PageMessage, SafeAreas, VERSION } from "../bridge.ts";

/** Safe areas as the macOS app sends them for a 1100 px wide window. */
const AREAS = {
	insets: { top: 32, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 77, y: 0, width: 1023, height: 32 },
	regions: [{ id: "window-controls", x: 9, y: 9, width: 60, height: 14 }],
} as const;

/** A control's box. */
const RECT = { x: 1030, y: 16, width: 58, height: 16 };

/** A point in the titlebar area, as the app has it. */
const AT = { x: 1040.5, y: 20 };

/** Numbers no message may carry. */
const BAD_NUMBERS = [-1, 1.5, 2 ** 53, "1", undefined];

describe("the safe areas the app sends", () => {
	it("pass as the macOS app sends them, alone, in window.piHost and in a message, with their number", () => {
		assert.equal(checkValue(SafeAreas, AREAS), undefined);
		assert.equal(checkValue(HostValues, { version: VERSION, sequence: 1, safeAreas: AREAS }), undefined);
		assert.equal(
			checkValue(HostMessage, { kind: "safe-areas", version: VERSION, sequence: 2, safeAreas: AREAS }),
			undefined,
		);
		assert.equal(
			checkValue(HostMessage, { kind: "show", version: VERSION, sequence: 3, safeAreas: AREAS }),
			undefined,
		);
		assert.equal(
			checkValue(HostMessage, {
				kind: "safe-areas",
				version: VERSION,
				sequence: Number.MAX_SAFE_INTEGER,
				safeAreas: AREAS,
			}),
			undefined,
		);
	});

	it("are refused with a version of their own (it is the message's), lengths no window has, a wrong type, an unknown or missing field, bad regions, or null", () => {
		const refused = [
			{ ...AREAS, version: VERSION },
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

	it("are refused in a message of another kind or version, without a version, or with a bad number", () => {
		const message = { kind: "show", version: VERSION, sequence: 1, safeAreas: AREAS };
		assert.notEqual(checkValue(HostMessage, { ...message, kind: "navigate" }), undefined);
		assert.notEqual(checkValue(HostMessage, { ...message, version: VERSION + 1 }), undefined);
		assert.notEqual(checkValue(HostMessage, { ...message, version: undefined }), undefined);
		assert.notEqual(checkValue(HostValues, { version: VERSION + 1, sequence: 1, safeAreas: AREAS }), undefined);
		for (const sequence of BAD_NUMBERS) {
			assert.notEqual(checkValue(HostMessage, { ...message, kind: "safe-areas", sequence }), undefined);
			assert.notEqual(checkValue(HostMessage, { ...message, sequence }), undefined);
			assert.notEqual(
				checkValue(HostValues, { version: VERSION, sequence, safeAreas: AREAS }),
				undefined,
				String(sequence),
			);
		}
	});

	it("say this bridge's version, or not, whatever else they hold", () => {
		assert.equal(inThisVersion({ version: VERSION }), true);
		assert.equal(inThisVersion({ version: VERSION, anything: [] }), true);
		for (const value of [{ version: VERSION + 1 }, { version: String(VERSION) }, {}, null, VERSION, "1", undefined]) {
			assert.equal(inThisVersion(value), false, JSON.stringify(value));
		}
	});
});

describe("the app's pointer", () => {
	it("passes as a point or null, in the bridge's version", () => {
		assert.equal(
			checkValue(HostMessage, { kind: "pointer", version: VERSION, ask: 1, at: { x: 600.5, y: 16 } }),
			undefined,
		);
		assert.equal(checkValue(HostMessage, { kind: "pointer", version: VERSION, ask: 2, at: null }), undefined);
	});

	it("is refused in another version, without a point or a number, with a malformed one, or with a field more", () => {
		const refused = [
			{ kind: "pointer", version: VERSION + 1, ask: 1, at: null },
			{ kind: "pointer", version: VERSION, ask: 1 },
			{ kind: "pointer", version: VERSION, at: null },
			...BAD_NUMBERS.map((ask) => ({ kind: "pointer", version: VERSION, ask, at: null })),
			{ kind: "pointer", version: VERSION, ask: 1, at: { x: -1, y: 16 } },
			{ kind: "pointer", version: VERSION, ask: 1, at: { x: 600 } },
			{ kind: "pointer", version: VERSION, ask: 1, at: null, sequence: 1 },
		];
		for (const value of refused) assert.notEqual(checkValue(HostMessage, value), undefined, JSON.stringify(value));
	});
});

describe("the page's messages", () => {
	it("pass as hello and bye in the bridge's version, ready in it with a number, and an answer about the pointer with one", () => {
		assert.equal(checkValue(PageMessage, { kind: "hello", version: VERSION }), undefined);
		assert.equal(checkValue(PageMessage, { kind: "bye", version: VERSION }), undefined);
		assert.equal(checkValue(PageMessage, { kind: "ready", version: VERSION, sequence: 3 }), undefined);
		for (const control of [RECT, null]) {
			assert.equal(
				checkValue(PageMessage, { kind: "pointer", version: VERSION, sequence: 3, ask: 7, control }),
				undefined,
			);
		}
	});

	it("are refused with another version, a missing or bad number, a missing or malformed point or box, or another kind", () => {
		const answer = { kind: "pointer", version: VERSION, sequence: 1, ask: 7, control: RECT };
		const refused = [
			{ kind: "hello", version: VERSION + 1 },
			{ kind: "bye", version: VERSION + 1 },
			{ kind: "bye", version: VERSION, sequence: 1 },
			{ kind: "ready", version: VERSION + 1, sequence: 1 },
			{ kind: "ready", sequence: 1 },
			...BAD_NUMBERS.map((sequence) => ({ kind: "ready", version: VERSION, sequence })),
			...BAD_NUMBERS.map((sequence) => ({ ...answer, sequence })),
			{ ...answer, version: VERSION + 1 },
			{ ...answer, version: undefined },
			...BAD_NUMBERS.map((ask) => ({ ...answer, ask })),
			{ ...answer, at: AT },
			{ ...answer, control: undefined },
			{ ...answer, control: { ...RECT, x: -1 } },
			{ ...answer, controls: [] },
			{ kind: "navigate" },
		];
		for (const value of refused) assert.notEqual(checkValue(PageMessage, value), undefined, JSON.stringify(value));
	});
});

describe("what Radius adds (ERNDL-1199)", () => {
	const message = { kind: "show", version: VERSION, sequence: 1, safeAreas: AREAS };

	it("a link base in the values passes, absent too (the apps send none); empty, too long or not a string is refused", () => {
		const base = "https://radius.earendil.com/pi/acme/11111111-0000-4000-8000-000000000000";
		assert.equal(checkValue(HostMessage, { ...message, linkBase: base }), undefined);
		assert.equal(checkValue(HostMessage, { ...message, kind: "safe-areas", linkBase: base }), undefined);
		assert.equal(
			checkValue(HostValues, { version: VERSION, sequence: 0, safeAreas: AREAS, linkBase: base }),
			undefined,
		);
		for (const linkBase of ["", "x".repeat(2_049), null, 1])
			assert.notEqual(checkValue(HostMessage, { ...message, linkBase }), undefined, JSON.stringify(linkBase));
	});

	it("navigate passes with a key of 1 to 2,048 characters and its entry, push or replace, nothing else", () => {
		for (const entry of ["push", "replace"])
			assert.equal(checkValue(HostMessage, { kind: "navigate", version: VERSION, key: "/me", entry }), undefined);
		for (const value of [
			{ kind: "navigate", version: VERSION, key: "", entry: "push" },
			{ kind: "navigate", version: VERSION, key: `/${"x".repeat(2_048)}`, entry: "push" },
			{ kind: "navigate", version: VERSION + 1, key: "/me", entry: "push" },
			{ kind: "navigate", version: VERSION, key: "/me" },
			{ kind: "navigate", version: VERSION, key: "/me", entry: "reload" },
			{ kind: "navigate", version: VERSION, key: "/me", entry: "push", title: "" },
		])
			assert.notEqual(checkValue(HostMessage, value), undefined, JSON.stringify(value));
	});

	it("route and appearance pass as the page sends them; a title over 256, another preference or a field more is refused", () => {
		assert.equal(
			checkValue(PageMessage, { kind: "route", version: VERSION, key: "/w/a?view=x", title: "Pi" }),
			undefined,
		);
		for (const preference of ["system", "light", "dark"])
			assert.equal(checkValue(PageMessage, { kind: "appearance", version: VERSION, preference }), undefined);
		for (const value of [
			{ kind: "route", version: VERSION, key: "/", title: "x".repeat(257) },
			{ kind: "route", version: VERSION, key: "", title: "" },
			{ kind: "appearance", version: VERSION, preference: "sepia" },
			{ kind: "appearance", version: VERSION, preference: "dark", scheme: "dark" },
		])
			assert.notEqual(checkValue(PageMessage, value), undefined, JSON.stringify(value));
	});

	it("a route key is a plain absolute path of the page's own with an optional query", () => {
		for (const key of ["/", "/me", "/w/a/t/b?view=notes", "/w/%E2%9C%93"]) assert.equal(isRouteKey(key), true, key);
		for (const key of [
			"",
			"me",
			"//evil.example/me",
			"/a\\b",
			"/a#b",
			"/a\nb",
			"/a/../b",
			"/a/%2e%2e/b",
			"/a/./b",
			"/%E0%A4%A",
			`/${"x".repeat(2_048)}`,
		])
			assert.equal(isRouteKey(key), false, key);
	});
});
