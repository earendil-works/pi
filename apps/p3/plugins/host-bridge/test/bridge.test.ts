// The bridge's wire format (`bridge.ts`, ERNDL-1474), beyond the conformance cases every host runs
// (`fixture.test.ts`): the values pass as a host sends them, a link base among them or not, and are refused with a
// version of their own, a length no window has, a wrong type, a field more or missing, an empty region id, too many
// regions, a link base empty or too long, or as `null`; whether a value says this bridge's version, whatever else it
// holds; a host's reading of a page `hello` in another version names that version, and a report says why.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/p3/v1";
import { inThisVersion, readHostMessage, readPageMessage, Values, VERSION } from "../bridge.ts";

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
