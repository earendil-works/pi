// The providers plugin's contract for server code (`@earendil-works/p4/v1/server/providers`): pi-ai's providers
// the built-in kinds sign in with (`ModelProviderTypes`), where a model provider kind defines its models
// (`ModelDefinitions`, with pi-ai's models as summaries and plain definitions: `modelInfo`, `modelDefinition`), whether
// a list offers a model (`listOffers`), the sign-in flow over a pi-ai provider's login (`piAiFlow`), and a pi-ai
// credential a plugin stores in Secrets with its request auth, refreshed under its row's lease (`authorizeStored`,
// `settleStored`), as the built-in kinds keep theirs.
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
export { listOffers } from "./list-offers.ts";
export { modelDefinition, modelInfo } from "./model-definitions.ts";
export { authorizeStored, settleStored } from "./stored-credential.ts";

/**
 * A change of the row selecting a stored credential: how it signs in now, its refresh lease's holder (`""`: none), when
 * it last needed a sign-in (0: it works), its account's model ids after a rotation (`null`: all of them). An owner
 * keeps the fields its row has (one with all of its provider's models keeps no `models`).
 */
export const CredentialChange = obj({
	method: opt(SignInMethod),
	holder: opt(str()),
	failedAt: opt(EpochMs),
	models: opt(union([arr(ModelId), nul()])),
});

/** A change of the row selecting a stored credential (see `CredentialChange`). */
export type CredentialChange = Static<typeof CredentialChange>;

/**
 * A pi-ai credential stored in Secrets under thing `thing` at `token`, as the owner's row selecting it has it: how it
 * signs in, when it last needed a sign-in (0: it works), and which server host holds its refresh lease (`""`: none).
 */
export type StoredCredential = {
	readonly thing: ThingId;
	readonly token: string;
	readonly method: SignInMethod;
	readonly failedAt: EpochMs;
	readonly holder: string;
};

/**
 * What `authorizeStored` needs of a stored credential's owner: its Secrets, the server's host (whose incarnation holds
 * a refresh lease, and through which writes that outlive the owner's object go) and one transactional step on its row;
 * the rules on the row (a change counts only while it selects the token) are `authorizeStored`'s and `settleStored`'s.
 */
export type CredentialRow = {
	readonly secrets: Reference<typeof Secrets>;
	readonly host: Host<P4Principal>;
	/**
	 * In one transaction: `decide` gets the row (`undefined`: none) and answers what to write on it (`change`, none:
	 * nothing) and what to answer.
	 */
	step<T>(
		decide: (row: StoredCredential | undefined) => { readonly change?: CredentialChange; readonly answer: T },
		context: Context,
	): Promise<T>;
	/** `settleStored` through the owner's current object, under no caller's context: for a refresh that outlived it. */
	settleLater(token: string, change: CredentialChange): Promise<boolean>;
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
