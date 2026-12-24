// The cached provider probe's server facet: its kind served (signed in, the models as a list; no live catalog; pi's
// prompt cache settings, fixed), each cached provider's script kept in memory from its make (the server outlives the
// workers, not itself) and given in each request's auth as the test model provider's are, and the models' definitions
// (`ModelDefinitions`).
// roam-test: keeps state by thing (each provider's script; `src/api/v1/testing/kept-servers.ts`)

import { constant, defineFacet, invalid, type ThingId } from "@earendil-works/pi-roam/v1";
import { DEFAULT_PROMPT_CACHE, type ModelInfo, type ModelsRefreshedAt } from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { SCRIPT_ENV } from "../../../src/api/v1/testing/faux-model-provider/contract.ts";
import { CACHED_MODELS, CACHED_PROVIDER, CachedProvider } from "./contract.ts";
import { cachedProviderPlugin } from "./plugin.ts";

/** The models as rows, for the kind's `models` list. */
const CachedModelRows = cachedProviderPlugin.local("model-rows", {
	version: 1,
	params: {},
	members: { rows: ModelRows },
});

/** The models as the list shows them; they must stay without `thinkingLevels`, as an older plugin's rows. */
const INFOS = CACHED_MODELS.map(({ id, name, reasoning, contextWindow, cost }) => ({
	model: id,
	name,
	reasoning,
	contextWindow,
	cost,
})) as unknown as ModelInfo[];

export default defineFacet((host, self) => {
	/** Each cached provider's script, from its make. */
	const scripts = new Map<ThingId, readonly string[]>();
	host.serve(CachedModelRows, (_params, object) => ({ rows: modelRows(object, constant(INFOS)) }));
	thingServer(host, CachedProvider, {
		// `thing`'s script in each request's auth.
		implement: ({ thing, self: object }) => ({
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
			promptCache: constant(DEFAULT_PROMPT_CACHE),
			setPromptCache: async () => {
				throw invalid("args", "cached provider probe: its prompt cache settings are fixed");
			},
		}),
		making: async ({ thing, input }) => {
			if (input.script !== undefined) scripts.set(thing, input.script);
		},
	});
	self.contribute(ModelDefinitions, [
		{
			kind: CachedProvider.name,
			definition: async (_thing: unknown, model: string) => CACHED_MODELS.find(({ id }) => id === model),
		},
	]);
});
