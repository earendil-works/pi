// The cached provider probe's server facet: both kinds served (signed in, the one model as a list; no data of their
// own; no live catalog; pi's prompt cache settings, fixed) and the model's definition (`ModelDefinitions`).

import { constant, defineFacet, invalid, type P4Principal, type Self } from "@earendil-works/p4/v1";
import { DEFAULT_PROMPT_CACHE, type ModelsRefreshedAt } from "@earendil-works/p4/v1/providers";
import { thingServer } from "@earendil-works/p4/v1/server";
import { ModelDefinitions, ModelRows, modelRows } from "@earendil-works/p4/v1/server/providers";
import { CACHED_MODEL, CACHED_PROVIDER, CachedProvider, OldProvider } from "./contract.ts";
import { cachedProviderPlugin } from "./plugin.ts";

/** The one model as rows, for each kind's `models` list. */
const CachedModelRows = cachedProviderPlugin.local("model-rows", {
	version: 1,
	params: {},
	members: { rows: ModelRows },
});

/** The model as the list shows it. */
const INFOS = [
	{
		model: CACHED_MODEL.id,
		name: CACHED_MODEL.name,
		reasoning: CACHED_MODEL.reasoning,
		contextWindow: CACHED_MODEL.contextWindow,
		cost: CACHED_MODEL.cost,
	},
];

export default defineFacet((host, self) => {
	host.serve(CachedModelRows, (_params, object) => ({ rows: modelRows(object, constant(INFOS)) }));
	/** Version 3's members, which both kinds serve. */
	const common = (object: Self<P4Principal>) => ({
		info: constant({
			providerType: CACHED_PROVIDER,
			providerName: "Cached",
			method: "api_key" as const,
			status: "signedIn" as const,
			catalog: { kind: "listed" as const },
		}),
		// Read whole: one model.
		models: object.list("models", object.get(CachedModelRows, {}).rows).value,
		authorize: async () => ({ auth: { apiKey: "cached" } }),
		signInAgain: async () => {
			throw invalid("args", "cached provider probe: nothing to sign in to");
		},
		modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
		refreshModels: async () => {
			throw invalid("args", "cached provider probe: nothing to refresh");
		},
	});
	thingServer(host, CachedProvider, {
		implement: ({ self: object }) => ({
			...common(object),
			promptCache: constant(DEFAULT_PROMPT_CACHE),
			setPromptCache: async () => {
				throw invalid("args", "cached provider probe: its prompt cache settings are fixed");
			},
		}),
	});
	thingServer(host, OldProvider, { implement: ({ self: object }) => common(object) });
	self.contribute(
		ModelDefinitions,
		[CachedProvider, OldProvider].map((Kind) => ({
			kind: Kind.name,
			definition: async (_thing: unknown, model: string) => (model === CACHED_MODEL.id ? CACHED_MODEL : undefined),
		})),
	);
});
