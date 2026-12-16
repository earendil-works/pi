// Where a path is (`places.ts`): a name joins its folder, the root too.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { joined } from "../places.ts";

describe("a name in a folder", () => {
	it("joins it, the root too", () => {
		assert.equal(joined("/", "a"), "/a");
		assert.equal(joined("/b", "a"), "/b/a");
	});
});
