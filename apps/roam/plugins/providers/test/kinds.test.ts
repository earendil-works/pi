// The built-in provider list (`kinds.ts`): pi-ai's built-in providers and, after Google's, the Google AI Ultra plan's
// (pi-ai leaves it out: it needs the app's Google client), ids, names and sign-in labels, both ways, so
// the page, the worker and the server declare the kinds and list their flows without loading pi-ai's providers; and the
// providers whose OAuth shows a device code only; none named as a compatible endpoint's provider type.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { loadProvider } from "@earendil-works/pi-roam/v1/server";
import { COMPATIBLE_TYPE } from "../contract.ts";
import { BUILT_IN_PROVIDERS, type BuiltInProvider } from "../kinds.ts";
import { signInLabels } from "./server-world.ts";

describe("the built-in provider list", () => {
	it("is pi-ai's built-in providers and the Google AI Ultra plan's, ids, names and sign-in labels, in order, both ways", async () => {
		const ultra = await loadProvider("google-ai-ultra");
		assert.ok(ultra !== undefined);
		const expected = builtinProviders().flatMap((provider) =>
			provider.id === "google" ? [provider, ultra] : [provider],
		);
		const listed: readonly BuiltInProvider[] = BUILT_IN_PROVIDERS;
		assert.deepEqual(
			listed.map(({ deviceCode: _, ...provider }) => provider),
			expected.map((provider) => ({
				providerType: provider.id,
				name: provider.name,
				...signInLabels(provider),
			})),
		);
	});

	it("has no provider named as a compatible endpoint's provider type: its rows never meet a pi-ai provider's", () => {
		assert.equal(
			builtinProviders().some((provider) => provider.id === COMPATIBLE_TYPE),
			false,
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
});
