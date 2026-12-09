// The wire's constants and helpers apart from the schemas (`spec/wire.ts`): whether a value says this bridge's version,
// and where a text's first code points end, as the schema counts them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readPageMessage, TITLE_MAX } from "../spec/schemas.ts";
import { codePointsEnd, inThisVersion, VERSION } from "../spec/wire.ts";

describe("the version", () => {
	it("is this bridge's, or not, whatever else a value holds", () => {
		assert.equal(inThisVersion({ version: VERSION }), true);
		assert.equal(inThisVersion({ version: VERSION, anything: [] }), true);
		for (const value of [{ version: VERSION + 1 }, { version: String(VERSION) }, {}, null, VERSION, "1", undefined]) {
			assert.equal(inThisVersion(value), false, JSON.stringify(value));
		}
	});
});

/** `text`'s first `max` code points, as the route cuts a title. */
const prefix = (text: string, max: number) => text.slice(0, codePointsEnd(text, max));

describe("code points", () => {
	// A title cut by UTF-16 units can end in half a surrogate pair, which the host's schema refuses.
	it("a title is cut at 256 code points, at a code point's boundary, whole when shorter", () => {
		const whole = `${"x".repeat(255)}\u{1f642}`;
		assert.equal(prefix(whole, TITLE_MAX), whole);
		assert.equal(prefix(`${whole}tail`, TITLE_MAX), whole);
		assert.equal(prefix("\u{1f642}".repeat(300), TITLE_MAX), "\u{1f642}".repeat(256));
		// A lone surrogate counts one, as JSON Schema counts it.
		assert.equal(prefix("\ud800".repeat(300), TITLE_MAX), "\ud800".repeat(256));
		assert.equal(prefix("short", TITLE_MAX), "short");
		const cut = prefix(`${"x".repeat(255)}\u{1f642}\u{1f642}`, TITLE_MAX);
		assert.equal(
			readPageMessage({ kind: "route", version: VERSION, key: "/", title: cut, entry: "push" }).kind,
			"take",
		);
	});
});
