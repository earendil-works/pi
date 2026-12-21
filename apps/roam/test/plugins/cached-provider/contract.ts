// The cached provider probe (the providers plugin's worker tests): two model provider kinds with faux models answering
// what the thing's script says (the test model provider's scripts: `callAnswer`), "ok" without one. `CachedProvider` is
// born on the model provider interface's current version, its models with prompt cache tiers and prices at which
// warming pays off, so a session's worker warms them: `cached-1` (entries of 12 s: a refresh every 2 s) and
// `cached-slow` (5 minutes); `OldProvider` stops at version 3, a kind too old for a session's worker. The worker's
// probe lists the requests its models got.

import { arr, editor, int, method, obj, opt, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import {
	type ModelId,
	ModelProviderV2,
	ModelProviderV3,
	ModelProviderV5,
	type ProviderTypeId,
} from "@earendil-works/pi-roam/v1/providers";
import { cachedProviderPlugin } from "./plugin.ts";

/** A model provider kind implementing `ModelProviderV5` from its first version (no older history). */
export const CachedProvider = cachedProviderPlugin.thing("cached", {
	implements: ModelProviderV5,
	version: 1,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: obj({ script: opt(arr(str({ max: 10_000 }))) }),
});

/** A model provider kind implementing `ModelProviderV2`, then `ModelProviderV3`, never the version workers hold. */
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

/** Its models' definitions (pi-ai's `Model`, plain JSON), by prompt cache lifetime (seconds, the short tier). */
const cached = (id: string, short: number) => ({
	// Its models' ids, made here.
	id: id as ModelId,
	name: id,
	api: "faux",
	provider: CACHED_PROVIDER,
	baseUrl: "http://localhost:0",
	reasoning: false,
	input: ["text"],
	cost: { input: 80_000, output: 1000, cacheRead: 1000, cacheWrite: 100_000 },
	contextWindow: 128_000,
	maxTokens: 16_384,
	promptCache: { short, long: 3600 },
});

/** Its models: prices per million tokens high enough that refreshing even a short prompt's entry pays off. */
export const CACHED_MODELS = [cached("cached-1", 12), cached("cached-slow", 300)];

/** The model a turn of a test uses unless it names another: entries of 12 s. */
export const CACHED_MODEL = CACHED_MODELS[0]!;

/** One request a model of the probe got: its output cap (1: a cache refresh) and its first user message's text. */
export const CachedRequest = obj({ maxTokens: opt(int()), first: str() });

/** One request a model of the probe got (see `CachedRequest`). */
export type CachedRequest = Static<typeof CachedRequest>;

/** Session `session`'s worker's probe (the server only): the requests the probe's models got there, in order. */
export const CachedRequests = cachedProviderPlugin.remote("requests", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { requests: method(obj({}), arr(CachedRequest)) },
});
