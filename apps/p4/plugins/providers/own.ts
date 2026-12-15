// The providers plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import { listOf, obj, Server, str } from "@earendil-works/p4/v1";
import { type BUILT_IN_MODEL_PROVIDERS, ModelInfo, ModelsRefreshedAt, ProviderId } from "./contract.ts";
import { providersPlugin } from "./plugin.ts";

/** A built-in model provider kind (see `BUILT_IN_MODEL_PROVIDERS`). */
export type BuiltInModelProvider = (typeof BUILT_IN_MODEL_PROVIDERS)[number];

/**
 * One model provider's models (`provider`: its thing's id), one object for every session and page that holds it: its
 * provider's name, when its models were last refreshed (`refreshedAt`, the thing's `modelsRefreshedAt`: a refresh may
 * change their definitions, such as their prompt cache tiers, and no row), and, followed only while watched, its
 * account's models as a list (read whole, by name; an unchanged model keeps its row), as the thing's own `models` list
 * gives them (its name from its `info`). For the server, sessions' workers and any signed-in person: nothing in it is
 * secret or names a workspace or a thing.
 */
export const ModelProviderModels = providersPlugin.remote("model-provider-models", {
	version: 3,
	params: { provider: ProviderId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { providerName: str(), refreshedAt: ModelsRefreshedAt, models: listOf(ModelInfo) },
});

/**
 * The code of `SessionModels.definition`'s refusal of a model its provider doesn't offer (or a provider not listed):
 * the worker records it as refused, and tries any other failure again.
 */
export const NOT_OFFERED = providersPlugin.id("not-offered");
