// `withGranted` (`src/api/v1/granted.ts`): a reference whose binding granted every member named comes back as it is
// (typed with them); one that lacks any of them, or no reference, is `undefined`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withGranted } from "@earendil-works/p4/v1";

/** A reference as far as `withGranted` reads it: what its binding granted, and the grantable members it may have. */
type Held = { readonly granted: ReadonlySet<string>; readonly add?: () => void; readonly remove?: () => void };

describe("withGranted", () => {
	it("gives the reference back when its binding granted every member named", () => {
		const ref: Held = { granted: new Set(["add", "remove"]), add: () => {}, remove: () => {} };
		const narrowed = withGranted(ref, "add", "remove");
		assert.equal(narrowed, ref);
		// Typed with both: no optional call.
		narrowed?.add();
	});

	it("is undefined when one member named is not granted, or for no reference", () => {
		const ref: Held = { granted: new Set(["add"]), add: () => {} };
		assert.equal(withGranted(ref, "add", "remove"), undefined);
		assert.equal(withGranted<Held, "add">(undefined, "add"), undefined);
	});
});
