// The test model provider on the server: each thing's script in its own store, its two faux models (and its image and
// classifier models, for tools) and `authorize`.
// `authorize` gives the script in the request's environment, no key; `signInAgain` and `refreshModels` are refused:
// nothing to sign in to, no live catalog.

import {
	arr,
	constant,
	defineFacet,
	invalid,
	json,
	method,
	obj,
	opt,
	str,
	ThingId,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { DEFAULT_PROMPT_CACHE, type ModelsRefreshedAt, PromptCache } from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelRows, setPromptCache } from "@earendil-works/pi-roam/v1/server/providers";
import {
	FAUX_MODELS,
	FAUX_PROVIDER,
	FAUX_TYPED_MODELS,
	FauxModelProvider,
	fauxPlugin,
	SCRIPT_ENV,
} from "./contract.ts";

/** Each test model provider's script. */
const Scripts = fauxPlugin.table("scripts", {
	version: 1,
	columns: { thing: ThingId, script: json(arr(str()), { version: 1 }) },
	key: ["thing"],
});

/** The store of the scripts (server code of this plugin). */
const ScriptStore = fauxPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ thing: ThingId, script: opt(arr(str())) })),
		get: method(obj({ thing: ThingId }), arr(str())),
		remove: method(obj({ thing: ThingId })),
	},
});

/** Each test model provider's prompt cache settings. */
const PromptCacheValue = fauxPlugin.thingValue(FauxModelProvider, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: DEFAULT_PROMPT_CACHE,
});

/** The kind's models as rows, for its `models` list (every thing's the same two). */
const FauxModelRows = fauxPlugin.local("model-rows", { version: 1, params: {}, members: { rows: ModelRows } });

/** The image and classifier models as `ModelDefinitions`' `typed` lists them. */
const TYPED = FAUX_TYPED_MODELS.map((model) => ({
	type: model.type,
	model: model.id,
	name: model.name,
	input: model.input,
	...(model.type === "image" ? { output: model.output } : {}),
}));

/** The models as `models` lists them. */
const INFOS = FAUX_MODELS.map(({ id, name, reasoning, contextWindow, cost }) => ({
	model: id,
	name,
	reasoning,
	contextWindow,
	cost,
}));

export default defineFacet((host, self) => {
	host.serve(FauxModelRows, (_params, object) => ({ rows: modelRows(object, constant(INFOS)) }));
	host.serve(ScriptStore, (_params, object) => {
		const scripts = object.table(Scripts);
		const read = (thing: ThingId, tx: Tx) => tx.get(scripts, { thing });
		return {
			put: ({ thing, script }, ctx) =>
				object.tx(async (tx) => {
					tx.put(scripts, { thing, script: script ?? ["ok"] });
					return null;
				}, ctx),
			get: ({ thing }, ctx) => object.tx(async (tx) => (await read(thing, tx))?.script ?? ["ok"], ctx),
			remove: ({ thing }, ctx) =>
				object.tx(async (tx) => {
					tx.delete(scripts, { thing });
					return null;
				}, ctx),
		};
	});
	thingServer(host, FauxModelProvider, {
		values: [PromptCacheValue],
		implement: ({ thing, self: object }) => {
			const store = object.get(ScriptStore, {});
			const promptCache = PromptCacheValue.at(object, thing);
			return {
				info: constant({
					providerType: FAUX_PROVIDER,
					providerName: "Faux",
					method: "api_key" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				}),
				// Read whole: two models.
				models: object.list("models", object.get(FauxModelRows, {}).rows).value,
				authorize: async (_args, ctx) => ({
					auth: { apiKey: "test" },
					env: { [SCRIPT_ENV]: JSON.stringify(await store.get({ thing }, ctx)) },
				}),
				signInAgain: async () => {
					throw invalid("args", "pi.test-model-provider: nothing to sign in to");
				},
				// No live catalog: its two models are fixed.
				modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
				refreshModels: async () => {
					throw invalid("args", "pi.test-model-provider: nothing to refresh");
				},
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			await (await ctx.get(ScriptStore, {})).put({ thing, script: input.script }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(ScriptStore, {})).remove({ thing }, ctx);
		},
	});
	self.contribute(ModelDefinitions, [
		{
			kind: FauxModelProvider.name,
			definition: async (_thing, model) =>
				FAUX_MODELS.find(({ id }) => id === model) ?? FAUX_TYPED_MODELS.find(({ id }) => id === model),
			typed: async () => TYPED,
		},
	]);
});
