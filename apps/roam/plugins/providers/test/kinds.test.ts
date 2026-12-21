// The built-in provider list (`kinds.ts`): pi-ai's built-in providers, ids, names and sign-in labels, both ways, so
// the page, the worker and the server declare the kinds and list their flows without loading pi-ai's providers; and the
// providers whose OAuth shows a device code only; none named as a compatible endpoint's provider type.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { bool, editor, lit, obj, str, union } from "@earendil-works/pi-roam/v1";
import { builtInModelProviders, COMPATIBLE_TYPE, ModelProviderInput, ModelProviderV1 } from "../contract.ts";
import { BUILT_IN_PROVIDERS, type BuiltInProvider } from "../kinds.ts";
import { providersPlugin } from "../plugin.ts";
import { signInLabels } from "./server-world.ts";

describe("the built-in provider list", () => {
	it("is pi-ai's built-in providers, ids, names and sign-in labels, in its order, both ways", () => {
		const listed: readonly BuiltInProvider[] = BUILT_IN_PROVIDERS;
		assert.deepEqual(
			listed.map(({ deviceCode: _, ...provider }) => provider),
			builtinProviders().map((provider) => ({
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

describe("the built-in kinds' history", () => {
	// A reviewer's reproduction: version 2's step was rewritten with a later version's sources.
	it("keeps every published version's fingerprint: version 2 as published", () => {
		const PublishedSource = union([
			obj({ kind: lit("stored") }),
			obj({ kind: lit("env"), variable: str({ min: 1 }), followed: bool() }),
		]);
		const published = providersPlugin
			.thing("anthropic", {
				implements: ModelProviderV1,
				version: 1,
				make: { atLeast: editor, for: "people" },
				ticks: {},
				input: ModelProviderInput,
			})
			.evolve((e) => e.addState("source", PublishedSource));
		const now = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;
		const v2 = (
			versions: readonly { readonly contract: { readonly version: number; readonly fingerprint: string } }[],
		) => versions.find(({ contract }) => contract.version === 2)?.contract.fingerprint;
		assert.equal(v2(now.info.versions), v2(published.info.versions));
	});
});
