// The built-in provider list (`kinds.ts`): pi-ai's built-in providers, ids and names, both ways, so the page and the
// worker declare the kinds without loading pi-ai's providers.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { builtinProviders } from "@earendil-works/p4/v1/server";
import { BUILT_IN_PROVIDERS } from "../kinds.ts";

describe("the built-in provider list", () => {
	it("is pi-ai's built-in providers, ids and names, in its order, both ways", () => {
		assert.deepEqual(
			BUILT_IN_PROVIDERS.map(({ id, name }) => ({ id, name })),
			builtinProviders().map(({ id, name }) => ({ id, name })),
		);
	});
});
