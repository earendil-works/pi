// The cached provider probe's server facet: both kinds served (signed in, the models as a list; no live catalog; pi's
// prompt cache settings, fixed), each cached provider's script kept in memory from its make (the server outlives the
// workers, not itself) and given in each request's auth as the test model provider's are, and the models' definitions
// (`ModelDefinitions`).

import {
	constant,
	defineFacet,
	invalid,
	type PiRoamPrincipal,
	type Self,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { DEFAULT_PROMPT_CACHE, type ModelsRefreshedAt } from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { SCRIPT_ENV } from "../../../src/api/v1/testing/faux-model-provider/contract.ts";
import { CACHED_MODELS, CACHED_PROVIDER, CachedProvider, OldProvider } from "./contract.ts";
import { cachedProviderPlugin } from "./plugin.ts";

/** The models as rows, for each kind's `models` list. */
const CachedModelRows = cachedProviderPlugin.local("model-rows", {
	version: 1,
	params: {},
	members: { rows: ModelRows },
});

/** The models as the list shows them. */
const INFOS = CACHED_MODELS.map(({ id, name, reasoning, contextWindow, cost }) => ({
	model: id,
	name,
	reasoning,
	contextWindow,
	cost,
}));

export default defineFacet((host, self) => {
	/** Each cached provider's script, from its make. */
	const scripts = new Map<ThingId, readonly string[]>();
	host.serve(CachedModelRows, (_params, object) => ({ rows: modelRows(object, constant(INFOS)) }));
	/** Version 3's members, which both kinds serve; `thing`'s script in each request's auth. */
	const common = (thing: ThingId, object: Self<PiRoamPrincipal>) => ({
		info: constant({
			providerType: CACHED_PROVIDER,
			providerName: "Cached",
			method: "api_key" as const,
			status: "signedIn" as const,
			catalog: { kind: "listed" as const },
		}),
		// Read whole: two models.
		models: object.list("models", object.get(CachedModelRows, {}).rows).value,
		authorize: async () => ({
			auth: { apiKey: "cached" },
			env: { [SCRIPT_ENV]: JSON.stringify(scripts.get(thing) ?? ["ok"]) },
		}),
		signInAgain: async () => {
			throw invalid("args", "cached provider probe: nothing to sign in to");
		},
		modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
		refreshModels: async () => {
			throw invalid("args", "cached provider probe: nothing to refresh");
		},
	});
	thingServer(host, CachedProvider, {
		implement: ({ thing, self: object }) => ({
			...common(thing, object),
			promptCache: constant(DEFAULT_PROMPT_CACHE),
			setPromptCache: async () => {
				throw invalid("args", "cached provider probe: its prompt cache settings are fixed");
			},
		}),
		making: async ({ thing, input }) => {
			if (input.script !== undefined) scripts.set(thing, input.script);
		},
	});
	thingServer(host, OldProvider, { implement: ({ thing, self: object }) => common(thing, object) });
	self.contribute(
		ModelDefinitions,
		[CachedProvider, OldProvider].map((Kind) => ({
			kind: Kind.name,
			definition: async (_thing: unknown, model: string) => CACHED_MODELS.find(({ id }) => id === model),
		})),
	);
});
