// The bridge's constants apart from the schemas (`wire.ts`): whether a value says this bridge's version, whatever else
// it holds (a trust boundary: whatever the other side sent).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inThisVersion, VERSION } from "../wire.ts";

describe("the version", () => {
	it("is this bridge's, or not, whatever else a value holds", () => {
		assert.equal(inThisVersion({ version: VERSION }), true);
		assert.equal(inThisVersion({ version: VERSION, anything: [] }), true);
		for (const value of [{ version: VERSION + 1 }, { version: String(VERSION) }, {}, null, VERSION, "1", undefined]) {
			assert.equal(inThisVersion(value), false, JSON.stringify(value));
		}
	});
});
