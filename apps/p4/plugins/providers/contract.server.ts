// The providers plugin's contract for server code (`@earendil-works/p4/v1/server/providers`): pi-ai's providers
// the built-in kinds sign in with (`ModelProviderTypes`), where a model provider kind defines its models
// (`ModelDefinitions`) and whether a list offers a model (`listOffers`).
// The model providers' store, one provider's account models and the computation of which model providers reach some
// agents are the plugin's own (`own.server.ts`).

import type { Ctx, JsonValue, KindName, P4Principal, Provider, TableItem } from "@earendil-works/p4/v1";
import type { ModelId, ProviderId, ProviderTypeId } from "./contract.ts";
import { providersPlugin } from "./plugin.ts";

export { listOffers } from "./list-offers.ts";

/**
 * A pi-ai provider the built-in kinds sign in, refresh and list models with: its id (`providerType`), its name, and
 * loading it (its module imported at the first call, the same provider answered after it), so the server holds only the
 * providers in use.
 */
export type ModelProviderType = {
	readonly providerType: ProviderTypeId;
	readonly name: string;
	load(): Promise<Provider>;
};

/** pi-ai's providers the built-in kinds use, by provider id (the first by plugin name wins). */
export const ModelProviderTypes = providersPlugin.registry<
	readonly ModelProviderType[],
	ReadonlyMap<ProviderTypeId, TableItem<ModelProviderType>>
>("model-provider-types", { version: 1 });

/**
 * Where a model provider kind's models are defined: its kind's name, and model `model` of its thing `provider` as
 * pi-ai's definition (plain JSON), as the thing's account has it now (`undefined`: it has no such model).
 * `SessionModels` answers a session's worker from it, for every kind implementing the interface (a built-in kind's
 * entry reads its account; a test kind's or a third party's its own data).
 */
export type ModelDefinitionSource = {
	readonly kind: KindName;
	definition(provider: ProviderId, model: ModelId, ctx: Ctx<P4Principal>): Promise<JsonValue | undefined>;
};

/** The model definitions by kind name: one entry per kind; the first by plugin name wins, a duplicate is reported. */
export const ModelDefinitions = providersPlugin.registry<
	readonly ModelDefinitionSource[],
	ReadonlyMap<KindName, TableItem<ModelDefinitionSource>>
>("model-definitions", { version: 1 });
