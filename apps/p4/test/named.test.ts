// Named contexts (`named.ts`): one React context per name on the page, whichever copy of a contract asks, so a provider
// in one plugin's copy and a reader in another's meet.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { namedContext } from "@earendil-works/p4/v1/web";

describe("a named context", () => {
	it("is the same object for every ask of its name, made with the first ask's fallback", () => {
		const first = namedContext<string>("test.named.first", "fallback");
		assert.equal(namedContext<string>("test.named.first", "another"), first);
		assert.equal(first.displayName, "test.named.first");
		assert.notEqual(namedContext<string>("test.named.second", "fallback"), first);
	});
});
