// The cached provider probe (the providers plugin's worker tests): two model provider kinds with one faux model each,
// answering "ok". `CachedProvider` is born on the model provider interface's current version, its model with prompt
// cache tiers and prices at which warming pays off, so a session's worker warms it; `OldProvider` stops at version 3,
// a kind too old for a session's worker.

import { editor, obj } from "@earendil-works/p4/v1";
import {
	type ModelId,
	ModelProviderV2,
	ModelProviderV3,
	ModelProviderV4,
	type ProviderTypeId,
} from "@earendil-works/p4/v1/providers";
import { cachedProviderPlugin } from "./plugin.ts";

/** A model provider kind implementing `ModelProviderV4` from its first version (no older history). */
export const CachedProvider = cachedProviderPlugin.thing("cached", {
	implements: ModelProviderV4,
	version: 1,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: obj({}),
});

/** A model provider kind implementing `ModelProviderV2`, then `ModelProviderV3`, never `ModelProviderV4`. */
export const OldProvider = cachedProviderPlugin
	.thing("old", {
		implements: ModelProviderV2,
		version: 1,
		make: { atLeast: editor, for: "people" },
		ticks: {},
		input: obj({}),
	})
	.evolve((e) => e, { implements: ModelProviderV3 });

/** The pi-ai provider id of its models (the probe's own). */
export const CACHED_PROVIDER = "cached" as ProviderTypeId;

/**
 * Its model's definition (pi-ai's `Model`, plain JSON): 5-minute and 1-hour prompt cache tiers, and prices per million
 * tokens high enough that refreshing even a short prompt's entry pays off.
 */
export const CACHED_MODEL = {
	// Its model's id, made here.
	id: "cached-1" as ModelId,
	name: "cached-1",
	api: "faux",
	provider: CACHED_PROVIDER,
	baseUrl: "http://localhost:0",
	reasoning: false,
	input: ["text"],
	cost: { input: 80_000, output: 1000, cacheRead: 1000, cacheWrite: 100_000 },
	contextWindow: 128_000,
	maxTokens: 16_384,
	promptCache: { short: 300, long: 3600 },
};
