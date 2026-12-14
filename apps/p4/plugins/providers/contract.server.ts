// The providers plugin's contract for server code (`@earendil-works/p4/v1/server/providers`): pi-ai's providers
// the built-in kinds sign in with (`ModelProviderTypes`), where a model provider kind defines its models
// (`ModelDefinitions`, with pi-ai's models as summaries and plain definitions: `modelInfo`, `modelDefinition`), a
// kind's models as the rows of its `models` list (`ModelRows`, `modelRows`), whether
// a list offers a model (`listOffers`), the sign-in flow over a pi-ai provider's login (`piAiFlow`), and a pi-ai
// credential a plugin stores in Secrets with its request auth, refreshed under its row's lease (`authorizeStored`,
// `settleStored`), as the built-in kinds keep theirs.
// The model providers' store, one provider's account models and the computation of which model providers reach some
// agents are the plugin's own (`own.server.ts`).

import type {
	Api,
	Context,
	Ctx,
	EpochMs,
	Host,
	JsonValue,
	KindName,
	Model,
	P4Principal,
	Provider,
	Reference,
	TableItem,
	ThingId,
} from "@earendil-works/p4/v1";
import type { Secrets } from "@earendil-works/p4/v1/server/secrets";
import type { ModelId, ProviderId, ProviderTypeId, SignInMethod } from "./contract.ts";
import { providersPlugin } from "./plugin.ts";
import type { CredentialChange } from "./stored-credential.ts";

export { piAiFlow } from "./credential-flows.ts";
export { listOffers } from "./list-offers.ts";
export { modelDefinition, modelInfo } from "./model-definitions.ts";
export { ModelRows, modelRows } from "./model-rows.ts";
export { authorizeStored, CredentialChange, settleStored } from "./stored-credential.ts";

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
 * a refresh lease, and through which writes that outlive the owner's object go), one transactional step on its row and
 * the models its account's cut is made from; the rules on the row (a change counts only while it selects the token)
 * are `authorizeStored`'s and `settleStored`'s.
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
	/**
	 * The models a rotated credential's account is cut from (its provider's live catalog now): read only when its
	 * provider cuts (`filterModels`).
	 */
	models(ctx: Ctx<P4Principal>): Promise<readonly Model<Api>[]>;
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
