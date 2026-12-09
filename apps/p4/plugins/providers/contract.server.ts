// The providers plugin's server-side contract: the model providers' store, provider types, model definitions,
// account models and the computation of which model providers agents may use.

import {
	arr,
	type Brand,
	bool,
	type Ctx,
	EpochMs,
	type JsonValue,
	KindName,
	map,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type P4Principal,
	type Provider,
	queries,
	SessionId,
	type Static,
	str,
	type TableItem,
	union,
	unknown,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ModelId, ModelInfo, ProviderId, ProviderRows, ProviderTypeId, RequestAuth, SignInMethod } from "./contract.ts";
import { providersPlugin } from "./plugin.ts";

/**
 * A model provider as its many holders read it: its thing, its pi-ai provider, how it signed in, whether its last
 * refresh worked, and the ids of its account's models (`null`: all of its provider's). Never the credential.
 */
export const ModelProviderRow = obj({
	provider: ProviderId,
	providerType: ProviderTypeId,
	method: SignInMethod,
	status: oneOf("signedIn", "signInAgain"),
	models: union([arr(ModelId), nul()]),
});

/** A model provider as its many holders read it (see `ModelProviderRow`). */
export type ModelProviderRow = Static<typeof ModelProviderRow>;

/** This Pi's device id, which some providers' OAuth sign-ins send: made by the store at its first use. */
export type DeviceId = Brand<string, "pi.providers.device">;
export const DeviceId = str<DeviceId>();

/** Provider metadata that may be updated while the row still selects the writer's Secrets token. */
export const ProviderChange = obj({
	method: opt(SignInMethod),
	holder: opt(str()),
	failedAt: opt(EpochMs),
	models: opt(union([arr(ModelId), nul()])),
});

/** A conditional provider metadata update (see `ProviderChange`). */
export type ProviderChange = Static<typeof ProviderChange>;

/**
 * Every model provider of a built-in kind, keyed by its thing's id: its Secrets token, its account's model
 * ids, and its request auth, refreshed here and only here. Server code of this plugin only: it checks
 * no caller (the things layer admits them).
 */
export const ModelProviderStore = providersPlugin.local("model-providers", {
	version: 4,
	params: {},
	members: {
		/** Model provider `provider`'s row, without its Secrets token. */
		rows: queries(ModelProviderRow, { one: obj({ provider: ProviderId }) }),
		/** Stores a new model provider's credential in Pi's fixed file vault. */
		create: method(obj({ provider: ProviderId, providerType: ProviderTypeId, credential: unknown() })),
		/** Selects a new secret of the same provider (a sign-in again; another account allowed). */
		replace: method(obj({ provider: ProviderId, providerType: ProviderTypeId, credential: unknown() })),
		/** Removes a model provider's row. Safe to repeat. */
		remove: method(obj({ provider: ProviderId })),
		/** One request's auth for model provider `provider`, refreshed here when it expired (one refresh at a time). */
		authorize: method(obj({ provider: ProviderId }), RequestAuth),
		/** Changes metadata only while the row selects `expectedToken`; answers whether it did. */
		settle: method(obj({ provider: ProviderId, expectedToken: str(), change: ProviderChange }), bool()),
		/** This Pi's device id, made at its first use (an OAuth sign-in that sends one). */
		device: method(obj({}), DeviceId),
	},
});

/**
 * A pi-ai provider the built-in kinds sign in, refresh and list models with: its id (`providerType`), its name, and loading it (its
 * module imported at the first call, the same provider answered after it), so the server holds only the providers
 * in use.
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
 * Where a model provider kind's models are defined: its kind's name, and model `model` of its thing `provider` as pi-ai's
 * definition (plain JSON), as the thing's account has it now (`undefined`: it has no such model). `SessionModels`
 * answers a session's worker from it, for every kind implementing the interface (a built-in kind's entry reads its
 * account; a test kind's or a third party's its own data).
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

/**
 * Model provider `provider`'s account at pi-ai's provider `providerType` (its kind's), the same for every holder: its
 * pi-ai provider, its provider's name, its account's models as pi-ai's definitions (plain JSON) and as summaries; `null`
 * while it has no row of that provider (or its provider is gone). Live once its provider is loaded.
 */
export const ModelProviderAccount = providersPlugin.local("model-provider-account", {
	version: 1,
	params: { provider: ProviderId, providerType: ProviderTypeId },
	members: {
		account: union([
			nul(),
			obj({ providerType: ProviderTypeId, providerName: str(), models: arr(unknown()), infos: arr(ModelInfo) }),
		]),
	},
});

/**
 * Which model providers reach agents, nearest last, whether the list is complete (each listed one's rows in), the
 * listed ones' rows in that order and their kinds by provider (what `SessionModels.list` and `definition` read).
 */
const ProviderSet = { complete: bool(), providers: arr(ProviderId), rows: arr(ProviderRows), kinds: map(KindName) };

/** The model providers session `session`'s agent may Use: one computation for every holder of `SessionModels`. */
export const SessionModelSet = providersPlugin.local("session-model-set", {
	version: 1,
	params: { session: SessionId },
	members: ProviderSet,
});

/**
 * The model providers a new session's agents in `workspace` would get: one computation for every holder of
 * `NewSessionModels` there.
 */
export const NewSessionModelSet = providersPlugin.local("new-session-model-set", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: ProviderSet,
});
