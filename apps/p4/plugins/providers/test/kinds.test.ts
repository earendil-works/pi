// The built-in provider list (`kinds.ts`): pi-ai's built-in providers, ids, names and sign-in labels, both ways, so
// the page, the worker and the server declare the kinds and list their flows without loading pi-ai's providers; and the
// providers whose OAuth shows a device code only, and those with models that have prompt cache tiers.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { BUILT_IN_PROVIDERS, type BuiltInProvider } from "../kinds.ts";
import { signInLabels } from "./server-world.ts";

describe("the built-in provider list", () => {
	it("is pi-ai's built-in providers, ids, names and sign-in labels, in its order, both ways", () => {
		const listed: readonly BuiltInProvider[] = BUILT_IN_PROVIDERS;
		assert.deepEqual(
			listed.map(({ deviceCode: _, promptCache: __, ...provider }) => provider),
			builtinProviders().map((provider) => ({
				providerType: provider.id,
				name: provider.name,
				...signInLabels(provider),
			})),
		);
	});

	it("names the providers whose OAuth shows a device code only: the sign-in form opens no tab for them", () => {
		// pi-ai's device-code-only logins (its oauth modules showing a device code and never an address).
		const listed: readonly BuiltInProvider[] = BUILT_IN_PROVIDERS;
		assert.deepEqual(
			listed.filter(({ deviceCode }) => deviceCode === true).map(({ providerType }) => providerType),
			["github-copilot", "kimi-coding", "meta", "xai"],
		);
	});

	it("names the providers with models that have prompt cache tiers: their Settings part shows the prompt cache rows", () => {
		const listed: readonly BuiltInProvider[] = BUILT_IN_PROVIDERS;
		assert.deepEqual(
			listed.filter(({ promptCache }) => promptCache === true).map(({ providerType }) => providerType),
			builtinProviders()
				.filter((provider) => provider.getModels().some((model) => model.promptCache !== undefined))
				.map((provider) => provider.id),
		);
	});
});
