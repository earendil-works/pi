// The providers plugin's contract for server code (`@earendil-works/p4/v1/server/providers`): pi-ai's providers
// the built-in kinds sign in with (`ModelProviderTypes`), where a model provider kind defines its models
// (`ModelDefinitions`, with pi-ai's models as summaries and plain definitions: `modelInfo`, `modelDefinition`), whether
// a list offers a model (`listOffers`), the sign-in flow over a pi-ai provider's login (`piAiFlow`), and a pi-ai
// credential a plugin keeps in Secrets with its request auth, refreshed under its row's lease (`authorizeKept`,
// `leaseOf`), as the built-in kinds keep theirs.
// The model providers' store, one provider's account models and the computation of which model providers reach some
// agents are the plugin's own (`own.server.ts`).

import {
	arr,
	type Context,
	type Ctx,
	EpochMs,
	type Host,
	type JsonValue,
	type KindName,
	nul,
	obj,
	opt,
	type P4Principal,
	type Provider,
	type Reference,
	type Static,
	str,
	type TableItem,
	type ThingId,
	union,
} from "@earendil-works/p4/v1";
import type { Secrets } from "@earendil-works/p4/v1/server/secrets";
import { ModelId, type ProviderId, type ProviderTypeId, SignInMethod } from "./contract.ts";
import { providersPlugin } from "./plugin.ts";

export { piAiFlow } from "./credential-flows.ts";
export { authorizeKept, leaseOf } from "./kept-credential.ts";
export { listOffers } from "./list-offers.ts";
export { modelDefinition, modelInfo } from "./model-definitions.ts";

/**
 * A change of the row selecting a kept credential: how it signs in now, its refresh lease's holder (`""`: none), when
 * it last needed a sign-in (0: it works), its account's model ids after a rotation (`null`: all of them).
 */
export const KeptChange = obj({
	method: opt(SignInMethod),
	holder: opt(str()),
	failedAt: opt(EpochMs),
	models: opt(union([arr(ModelId), nul()])),
});

/** A change of the row selecting a kept credential (see `KeptChange`). */
export type KeptChange = Static<typeof KeptChange>;

/**
 * A pi-ai credential kept in Secrets under thing `thing` at `token`, as the owner's row selecting it has it: how it
 * signs in, when it last needed a sign-in (0: it works), and which server host holds its refresh lease (`""`: none).
 */
export type KeptCredential = {
	readonly thing: ThingId;
	readonly token: string;
	readonly method: SignInMethod;
	readonly failedAt: EpochMs;
	readonly holder: string;
};

/** A refresh lease asked of the owner's row (see `leaseOf`). */
export type KeptLease =
	| { readonly kind: "leased"; readonly row: KeptCredential }
	| { readonly kind: "held" }
	| { readonly kind: "cooling" }
	| { readonly kind: "changed" };

/**
 * What `authorizeKept` needs of a kept credential's owner: its Secrets, the server's host (whose incarnation holds a
 * lease, and through which writes that outlive the owner's object go) and its row's writes, each only while the row
 * still selects `token`.
 */
export type KeptRow = {
	readonly secrets: Reference<typeof Secrets>;
	readonly host: Host<P4Principal>;
	/** In one transaction: `leaseOf` the row for `holder`, writing `{ holder }` when it answers `leased`. */
	lease(token: string, holder: string, context: Context): Promise<KeptLease>;
	/** Changes the row by `change` while it still selects `token`; whether it did. */
	settle(token: string, change: KeptChange, context: Context): Promise<boolean>;
	/** `settle` through the owner's current object, under no caller's context: for a refresh that outlived this one. */
	settleLater(token: string, change: KeptChange): Promise<boolean>;
};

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
