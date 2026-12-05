// The built-in provider list (`kinds.ts`): pi-ai's built-in providers, ids, names and sign-in labels, both ways, so
// the page, the worker and the server declare the kinds and list their flows without loading pi-ai's providers.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { BUILT_IN_PROVIDERS } from "../kinds.ts";
import { signInLabels } from "./server-world.ts";

describe("the built-in provider list", () => {
	it("is pi-ai's built-in providers, ids, names and sign-in labels, in its order, both ways", () => {
		assert.deepEqual(
			BUILT_IN_PROVIDERS,
			builtinProviders().map((provider) => ({
				providerType: provider.id,
				name: provider.name,
				...signInLabels(provider),
			})),
		);
	});
});
