// The bridge's wire format (`bridge.ts`, ERNDL-1474), beyond the conformance cases every host runs
// (`fixture.test.ts`): the values pass as a host sends them, a link base among them or not, and are refused with a
// version of their own, a length no window has, a wrong type, a field more or missing, an empty region id, too many
// regions, a link base empty or too long, or as `null`; whether a value says this bridge's version, whatever else it
// holds; a host's reading of a page `hello` in another version names that version, and a report says why. Region ids
// are unique within one `hello` or `values` (a repeated one reported). A route's key and title count code points where
// they are used, as the schema counts them: the longest key the schema takes is a route of the page's own, and a title
// is cut at a code point's boundary, never between a surrogate pair's halves.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/p4/v1";
import {
	codePointsPrefix,
	inThisVersion,
	isRouteKey,
	readHostMessage,
	readPageMessage,
	TITLE_MAX,
	Values,
	VERSION,
} from "../bridge.ts";

/** Values as the macOS app sends them for a 1100 px wide window. */
const VALUES = {
	insets: { top: 32, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 77, y: 0, width: 1023, height: 32 },
	regions: [{ id: "window-controls", x: 9, y: 9, width: 60, height: 14 }],
} as const;

describe("the values", () => {
	it("pass as a host sends them, with a link base or without", () => {
		assert.equal(checkValue(Values, VALUES), undefined);
		assert.equal(checkValue(Values, { ...VALUES, linkBase: "https://radius.example/pi/acme/p1" }), undefined);
	});

	it("are refused with a version of their own, a length no window has, a wrong type, a field more or missing, bad regions, a bad link base, or null", () => {
		const refused = [
			{ ...VALUES, version: VERSION },
			{ ...VALUES, insets: { ...VALUES.insets, top: -1 } },
			{ ...VALUES, insets: { ...VALUES.insets, top: 1e9 } },
			{ ...VALUES, titlebarArea: { ...VALUES.titlebarArea, width: "wide" } },
			{ ...VALUES, extra: true },
			{ ...VALUES, insets: undefined },
			{ ...VALUES, regions: [{ ...VALUES.regions[0], id: "" }] },
			{ ...VALUES, regions: Array.from({ length: 17 }, () => VALUES.regions[0]) },
			{ ...VALUES, linkBase: "" },
			{ ...VALUES, linkBase: "x".repeat(2_049) },
			{ ...VALUES, linkBase: null },
			null,
		];
		for (const value of refused) assert.notEqual(checkValue(Values, value), undefined, JSON.stringify(value));
	});
});

describe("the version", () => {
	it("is this bridge's, or not, whatever else a value holds", () => {
		assert.equal(inThisVersion({ version: VERSION }), true);
		assert.equal(inThisVersion({ version: VERSION, anything: [] }), true);
		for (const value of [{ version: VERSION + 1 }, { version: String(VERSION) }, {}, null, VERSION, "1", undefined]) {
			assert.equal(inThisVersion(value), false, JSON.stringify(value));
		}
	});

	it("of a page hello in another version is what a host reads, and a report says why", () => {
		assert.deepEqual(readPageMessage({ kind: "hello", version: 3 }), { kind: "foreign", version: 3 });
		assert.deepEqual(readPageMessage({ kind: "hello", version: 1.5 }), { kind: "ignore" });
		const reading = readHostMessage({ kind: "values", version: VERSION, sequence: -1, values: VALUES });
		assert.equal(reading.kind, "report");
		assert.match(reading.kind === "report" ? reading.why : "", /sequence/);
	});
});

describe("region ids", () => {
	// Astra, round 1 of the port: two regions named `window-controls` were taken (ERNDL-1474 §3: unique in a message).
	it("repeated in a hello or a values message are reported; distinct ones taken", () => {
		const twice = { ...VALUES, regions: [VALUES.regions[0], { ...VALUES.regions[0], x: 100 }] };
		const hello = { kind: "hello", version: VERSION, sequence: 1, capabilities: [] };
		const values = { kind: "values", version: VERSION, sequence: 2 };
		for (const message of [hello, values]) {
			const reading = readHostMessage({ ...message, values: twice });
			assert.equal(reading.kind, "report", message.kind);
			assert.match(reading.kind === "report" ? reading.why : "", /window-controls/);
			const distinct = { ...twice, regions: [twice.regions[0], { ...twice.regions[1]!, id: "pi-switcher" }] };
			assert.equal(readHostMessage({ ...message, values: distinct }).kind, "take", message.kind);
		}
	});
});

describe("a route's key and title in code points", () => {
	// Astra, round 1 of the port: the schema took a key of 2,048 code points that `isRouteKey` refused (UTF-16 units).
	it("the longest key the schema takes is a route of the page's own; one code point more is not", () => {
		const key = `/${"x".repeat(2_046)}\u{1f642}`;
		assert.equal(Array.from(key).length, 2_048);
		assert.equal(readHostMessage({ kind: "navigate", version: VERSION, key, entry: "replace" }).kind, "take");
		assert.equal(isRouteKey(key), true);
		assert.equal(isRouteKey(`${key}x`), false);
		assert.equal(isRouteKey(`/${"\u{1f642}".repeat(2_047)}`), true);
		assert.equal(isRouteKey(`/${"\u{1f642}".repeat(2_048)}`), false);
	});

	// Astra, round 1 of the port: a title of 256 code points ending in an emoji reached the host ending in a lone half.
	it("a title is cut at 256 code points, at a code point's boundary, whole when shorter", () => {
		const whole = `${"x".repeat(255)}\u{1f642}`;
		assert.equal(codePointsPrefix(whole, TITLE_MAX), whole);
		assert.equal(codePointsPrefix(`${whole}tail`, TITLE_MAX), whole);
		assert.equal(codePointsPrefix("\u{1f642}".repeat(300), TITLE_MAX), "\u{1f642}".repeat(256));
		// A lone surrogate counts one, as JSON Schema counts it.
		assert.equal(codePointsPrefix("\ud800".repeat(300), TITLE_MAX), "\ud800".repeat(256));
		assert.equal(codePointsPrefix("short", TITLE_MAX), "short");
		const cut = codePointsPrefix(`${"x".repeat(255)}\u{1f642}\u{1f642}`, TITLE_MAX);
		assert.equal(
			readPageMessage({ kind: "route", version: VERSION, key: "/", title: cut, entry: "push" }).kind,
			"take",
		);
	});
});
