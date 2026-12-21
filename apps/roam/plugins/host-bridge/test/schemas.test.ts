// The wire format's schemas and readers (`spec/schemas.ts`), beyond the conformance cases every host runs
// (`conformance.test.ts`): the values' bounds, a foreign `hello`'s version, unique region ids, and a route key counted
// in code points as the schema counts it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { isRouteKey, readHostMessage, readPageMessage, Values } from "../spec/schemas.ts";
import { VERSION } from "../spec/wire.ts";

/** Values as the macOS app sends them for a 1100 px wide window. */
const VALUES = {
	insets: { top: 32, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 77, y: 0, width: 1023, height: 32 },
	regions: [{ id: "window-controls", x: 9, y: 9, width: 60, height: 14 }],
} as const;

describe("the values", () => {
	it("pass as a host sends them, with a link base or without, with the titlebar area's right inset or without", () => {
		assert.equal(checkValue(Values, VALUES), undefined);
		assert.equal(checkValue(Values, { ...VALUES, titlebarAreaInsetRight: 0 }), undefined);
		assert.equal(checkValue(Values, { ...VALUES, linkBase: "https://radius.example/pi/acme/p1" }), undefined);
	});

	it("are refused with a version of their own, a length no window has, a wrong type, a field more or missing, bad regions, a bad link base, or null", () => {
		const refused = [
			{ ...VALUES, version: VERSION },
			{ ...VALUES, insets: { ...VALUES.insets, top: -1 } },
			{ ...VALUES, insets: { ...VALUES.insets, top: 1e9 } },
			{ ...VALUES, titlebarArea: { ...VALUES.titlebarArea, width: "wide" } },
			{ ...VALUES, titlebarAreaInsetRight: -1 },
			{ ...VALUES, titlebarAreaInsetRight: null },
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
	it("of a page hello in another version is what a host reads, and a report says why", () => {
		assert.deepEqual(readPageMessage({ kind: "hello", version: 3 }), { kind: "foreign", version: 3 });
		assert.deepEqual(readPageMessage({ kind: "hello", version: 1.5 }), { kind: "ignore" });
		const reading = readHostMessage({ kind: "values", version: VERSION, sequence: -1, values: VALUES });
		assert.equal(reading.kind, "report");
		assert.match(reading.kind === "report" ? reading.why : "", /sequence/);
	});
});

describe("region ids", () => {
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

describe("a route's key in code points", () => {
	// Counted in UTF-16 units, a key the schema takes would be refused.
	it("the longest key the schema takes is a route of the page's own; one code point more is not", () => {
		const key = `/${"x".repeat(2_046)}\u{1f642}`;
		assert.equal(Array.from(key).length, 2_048);
		assert.equal(readHostMessage({ kind: "navigate", version: VERSION, key, entry: "replace" }).kind, "take");
		assert.equal(isRouteKey(key), true);
		assert.equal(isRouteKey(`${key}x`), false);
		assert.equal(isRouteKey(`/${"\u{1f642}".repeat(2_047)}`), true);
		assert.equal(isRouteKey(`/${"\u{1f642}".repeat(2_048)}`), false);
	});
});
