// The providers plugin's own names for its server facet, which its facets share: not its public API (its contract
// files), so no other plugin imports them.

import {
	arr,
	type Brand,
	bool,
	ConfigLayer,
	int,
	KindName,
	lit,
	MessageSchema,
	map,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	ordered,
	PersonId,
	queries,
	type Static,
	str,
	ThingId,
	union,
	unknown,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AttemptId, FlowName } from "@earendil-works/pi-roam/v1/auth";
import { KeptDeclaration } from "@earendil-works/pi-roam/v1/server";
import { AccountCatalog } from "./catalog-models.ts";
import {
	ConfigRevision,
	ConnectionPatch,
	HeaderName,
	KeyProblem,
	ListedProvider,
	ModelCatalog,
	ModelId,
	ModelInfo,
	ModelsRefreshedAt,
	ModelView,
	PromptCache,
	PromptCacheChange,
	ProviderId,
	ProviderRows,
	ProviderTypeId,
	RequestAuth,
	SignInMethod,
	TypedModelInfo,
} from "./contract.ts";
import { ModelRows } from "./model-rows.ts";
import { providersPlugin } from "./plugin.ts";
import { CredentialChange } from "./stored-credential.ts";

/**
 * Where a model provider's requests go, as far as its configuration overrides it: the provider's `baseUrl` and `api`,
 * and each model that sets its own (`models`, by model, none for a model inheriting the connection). Absent fields: the
 * provider's defaults. The default route has no field and no model. What a stored credential was signed in for.
 */
export const Route = obj({
	baseUrl: opt(str()),
	api: opt(str()),
	models: arr(obj({ model: ModelId, baseUrl: opt(str()), api: opt(str()) })),
});

/** Where a model provider's requests go (see `Route`). */
export type Route = Static<typeof Route>;

/**
 * Where a model provider's key comes from when no models.json entry declares one: Secrets (`secret`, a sign-in), an
 * owner's `"$NAME"` or `"!command"` key value (`config-value`), or nowhere (`none`).
 */
export const KeyFrom = oneOf("secret", "config-value", "none");

/** Where a model provider's key comes from (see `KeyFrom`). */
export type KeyFrom = Static<typeof KeyFrom>;

/** A configured header of an app-made configuration: a plain value, or an owner's `"$NAME"`/`"!command"` value. */
export const StoredHeader = obj({ name: str(), kind: oneOf("plain", "config-value"), value: str() });

/** A configured header (see `StoredHeader`). */
export type StoredHeader = Static<typeof StoredHeader>;

/**
 * An app-made provider's configuration as the store keeps it: its connection (`baseUrl`, `api`, `compat`,
 * `authHeader`), headers, custom models and overrides (JSON records, checked at each write), and its revision.
 * Server code of this plugin only: an owner's header value is in it as its text.
 */
export const StoredConfig = obj({
	provider: ProviderId,
	connection: map(unknown()),
	headers: arr(StoredHeader),
	models: arr(map(unknown())),
	overrides: map(map(unknown())),
	revision: ConfigRevision,
});

/** An app-made provider's configuration (see `StoredConfig`). */
export type StoredConfig = Static<typeof StoredConfig>;

/**
 * One model's definition as a request is bound to it (`ModelProviderAccount.bound`): pi-ai's model as plain JSON, its
 * revision (a uuidv7 per composed model object), and the configuration revision it was composed from.
 */
export const BoundDefinition = obj({ definition: unknown(), revision: str(), setup: ConfigRevision });

/** One model's definition as a request is bound to it (see `BoundDefinition`). */
export type BoundDefinition = Static<typeof BoundDefinition>;

/**
 * A model provider as its many holders read it: its thing, its pi-ai provider, how it signed in, whether its last
 * refresh worked, the ids of its account's models (`null`: all of its provider's), its prompt cache settings and where
 * its key comes from. Never the credential.
 */
export const ModelProviderRow = obj({
	provider: ProviderId,
	providerType: ProviderTypeId,
	method: SignInMethod,
	status: oneOf("signedIn", "signInAgain"),
	models: union([arr(ModelId), nul()]),
	promptCache: PromptCache,
	/** Where its key comes from (`KeyFrom`); for an owner's key value, the variables it reads and whether it runs a command. */
	keyFrom: KeyFrom,
	keyVariables: arr(str()),
	keyCommand: bool(),
	/** The digest of an owner's key value's text (`""`: none), what its own catalog is bound to; never the text. */
	keyDigest: str(),
	/** The route its stored credential was signed in for (absent: the default route). */
	signedFor: opt(Route),
});

/** A model provider as its many holders read it (see `ModelProviderRow`). */
export type ModelProviderRow = Static<typeof ModelProviderRow>;

/** This Pi's device id, which some providers' OAuth sign-ins send: made by the store at its first use. */
export type DeviceId = Brand<string, "pi.providers.device">;

export const DeviceId = str<DeviceId>();

/** A person's finished, unbound sign-in of the provider kind's flow. */
const ProviderSignInInput = obj({
	provider: ProviderId,
	providerType: ProviderTypeId,
	person: PersonId,
	attempt: AttemptId,
	flow: FlowName,
});

/** The attempt a Provider Make or Manage operation gives the store. */
export type ProviderSignIn = Static<typeof ProviderSignInInput>;

/**
 * A model provider's login as a restore carries it (`ModelProviderStore.logins`): its thing, its pi-ai provider and its
 * credential, plaintext (pi-ai's, JSON).
 */
export const CarriedLogin = obj({
	provider: ProviderId,
	providerType: ProviderTypeId,
	credential: unknown(),
	/** The route it was signed in for (absent: the default route). */
	signedFor: opt(Route),
});

/** A model provider's login as a restore carries it (see `CarriedLogin`). */
export type CarriedLogin = Static<typeof CarriedLogin>;

/**
 * Where a carried login goes on a restored Pi (`ModelProviderStore.placeOf`): a model provider of its provider type that
 * holds it already (`holds`), one of that type whose stored credential can't be used and whose route is the login's
 * (`signInAgain`: the carried login goes there, signed in at its configuration's `revision`), or none (`none`: a new
 * model provider gets it, only for a login of the default route).
 */
export const LoginPlace = union([
	obj({ kind: lit("holds"), provider: ProviderId }),
	obj({ kind: lit("signInAgain"), provider: ProviderId, revision: ConfigRevision }),
	obj({ kind: lit("none") }),
]);

/** Where a carried login goes on a restored Pi (see `LoginPlace`). */
export type LoginPlace = Static<typeof LoginPlace>;

/**
 * Every model provider of this plugin's kinds (a built-in kind's, a compatible endpoint), keyed by thing id: its Secrets token, model ids, and its request auth, refreshed here
 * and only here. Server code of this plugin only: it checks no caller (the things layer admits them).
 */
export const ModelProviderStore = providersPlugin.local("model-providers", {
	// 14: no logins following a variable: no `notFollowed`, `following`, `keyChanged` or `setNotFollowed`, no row
	// `source`. 15: kept providers, `createKept` and `settleKept`. 16: `authorize` only without a configuration,
	// `catalogAuth` with its key source, `saveCatalog` bound to it. 17: a carried login's route (`logins`, `placeOf`,
	// `LoginPlace.signInAgain`'s revision). 18: `request`'s `modelRevision`, checked in its turn. 19: `request` bound
	// to its model's revision alone, resolving from the configuration now. 20: a row's `keyDigest`; a catalog bound to
	// its key's identity, kept across a restart while that is the key.
	version: 20,
	params: {},
	members: {
		/**
		 * Model provider `provider`'s row (`one`) and the rows whose key is an owner's key value, by provider (`keyValues`,
		 * read whole), each without its Secrets token or key value's text.
		 */
		rows: queries(ModelProviderRow, { one: obj({ provider: ProviderId }), keyValues: obj({}) }),
		/**
		 * App-made configurations: model provider `provider`'s (`one`), and those with an owner's header value
		 * (`withValues`, index `by_values`), each as stored (`StoredConfig`).
		 */
		configs: queries(StoredConfig, { one: obj({ provider: ProviderId }), withValues: obj({}) }),
		/**
		 * The configuration setters (Configure): each changes model provider `provider`'s app-made configuration, checked
		 * whole (`checkConfig`) before it commits, and answers it as committed (its revision new). `owner`: whether the
		 * caller is one of the Pi's owners: a provider whose key or a header is an owner's value takes owners' changes
		 * only (`pi.providers.owners-only`). A change of the route (the provider's or a
		 * model's `baseUrl` or `api`) clears a stored credential: it was signed in for another destination.
		 */
		setConnection: method(obj({ provider: ProviderId, owner: bool(), patch: ConnectionPatch }), StoredConfig),
		/** A plain header (`value` as typed, never parsed; `null` removes the header). */
		setHeader: method(
			obj({ provider: ProviderId, owner: bool(), name: HeaderName, value: union([str({ max: 8000 }), nul()]) }),
			StoredConfig,
		),
		/** Custom model `model` set to `definition` (pi's model entry, its `id` `model`) or removed (`null`). */
		setModel: method(
			obj({ provider: ProviderId, owner: bool(), model: ModelId, definition: union([map(unknown()), nul()]) }),
			StoredConfig,
		),
		/** Model `model`'s override changed field by field (`patch`; a `null` field removed). */
		setOverride: method(
			obj({ provider: ProviderId, owner: bool(), model: ModelId, patch: map(unknown()) }),
			StoredConfig,
		),
		/** The whole configuration as pi's entry less its key and headers, while it is still at `revision`. */
		replaceConfig: method(
			obj({ provider: ProviderId, owner: bool(), config: map(unknown()), revision: ConfigRevision }),
			StoredConfig,
		),
		/**
		 * An owner's `"$NAME"`/`"!command"` key (its text), while the configuration is still at `revision`: the key from
		 * now on, the stored credential removed (one key per provider). Owners only (the caller checks).
		 */
		setKeyValue: method(
			obj({ provider: ProviderId, keyValue: str({ min: 1, max: 4000 }), revision: ConfigRevision }),
			StoredConfig,
		),
		/**
		 * An owner's `"$NAME"`/`"!command"` header value (its text; `null` removes the header), while the configuration
		 * is still at `revision`; the selected key stays. Owners only (the caller checks).
		 */
		setHeaderValue: method(
			obj({
				provider: ProviderId,
				name: HeaderName,
				value: union([str({ min: 1, max: 4000 }), nul()]),
				revision: ConfigRevision,
			}),
			StoredConfig,
		),
		/**
		 * The owner's own values of model provider `provider`: its key value's text (none: its key is no owner's value)
		 * and each owner's header value's text, by header. For `ProviderKeys` only (owners): never a stored secret.
		 */
		ownerValues: method(obj({ provider: ProviderId }), obj({ key: opt(str()), headers: map(str()) })),
		/**
		 * What went wrong when the last request resolved model provider `provider`'s key or a header, by provider, with
		 * the configuration revision it was met at (in memory: a change of its key, a sign-in or another configuration
		 * drops it, the next request that succeeds with the same inputs clears it). Never a value.
		 */
		problems: map(obj({ problem: KeyProblem, revision: ConfigRevision })),
		/**
		 * Which secret model provider `provider`'s login selects (`one`; its Secrets token, opaque): for its account alone,
		 * which shows its own catalog only while it was fetched with that secret.
		 */
		tokens: queries(obj({ provider: ProviderId, token: str() }), { one: obj({ provider: ProviderId }) }),
		/**
		 * Model provider `provider`'s own model catalog as last saved (`one`; none yet: its provider's, cut by its row's
		 * `models`) and the secret it was fetched with: for its account alone, never for the many holders of `rows`.
		 */
		catalogs: queries(obj({ provider: ProviderId, token: str(), catalog: AccountCatalog }), {
			one: obj({ provider: ProviderId }),
		}),
		/** Selects the maker's finished sign-in for a new model provider. */
		create: method(ProviderSignInInput),
		/**
		 * Writes a new kept model provider's row (`keyFrom` `none`: its key is its file entry's, or a sign-in later): a
		 * kept make holds no sign-in.
		 */
		createKept: method(obj({ provider: ProviderId, providerType: ProviderTypeId })),
		/**
		 * A kept provider's entry applied (the keeper's `update`) at models.json's state `generation`: a stored credential
		 * signed in for another route than `route` (the entry's) is cleared, fenced by the generation (`staleConfig`).
		 */
		settleKept: method(obj({ provider: ProviderId, generation: int({ min: 1 }), route: Route })),
		/**
		 * Selects the maker's finished sign-in for a new compatible endpoint with its connection (`connection`, checked
		 * whole: its first configuration), the credential for the route that connection gives.
		 */
		createConnected: method(obj({ signIn: ProviderSignInInput, connection: map(unknown()) })),
		/**
		 * Selects a finished sign-in of the same provider type, replacing the old secret and its source: while the key
		 * source is still the one read before it was saved, and the provider has the default route (no configuration of
		 * its address: a sign-in is for one destination, `signInAt`).
		 */
		replace: method(ProviderSignInInput),
		/**
		 * Selects a finished sign-in for model provider `provider` while its configuration is still at `revision` and its
		 * key source still the one read before it was saved: the credential for the route the configuration gives now.
		 */
		signInAt: method(obj({ signIn: ProviderSignInInput, revision: ConfigRevision })),
		/** Changes model provider `provider`'s prompt cache settings (the fields given); answers them as committed. */
		setPromptCache: method(obj({ provider: ProviderId, change: PromptCacheChange }), PromptCache),
		/** Removes a model provider's row and its own catalog. Safe to repeat. */
		remove: method(obj({ provider: ProviderId })),
		/**
		 * One request's auth for model provider `provider` with no configuration (a version 4 holder's `authorize({})`):
		 * refused `pi.providers.needs-model` when a configuration is there before or after its key was resolved. A stored
		 * credential is refreshed here when it expired (one request at a time per provider).
		 */
		authorize: method(obj({ provider: ProviderId }), RequestAuth),
		/**
		 * An own catalog's fetch's auth for model provider `provider` from its configuration now (no model's headers),
		 * with the key source it used (`keySource`: what `saveCatalog` binds the list to; never a key's text) and where
		 * its configuration sends requests (`destination`: its address; none, the provider's own).
		 */
		catalogAuth: method(
			obj({ provider: ProviderId }),
			obj({ auth: RequestAuth, keySource: str(), destination: opt(str()) }),
		),
		/**
		 * One request's auth for model `model` of model provider `provider`, bound to its definition's revision
		 * `modelRevision`: its key (a stored credential, an owner's or a file's key value resolved now), its configured
		 * headers (the provider's, then the model's) and `Authorization` when `authHeader`, from the configuration now.
		 * Refused `pi.providers.stale` when the model's definition is at another revision when its turn comes; resolved
		 * once more when the configuration or the key moved during the resolution (a wait ending at once), then
		 * `pi.providers.key-switched`. One request at a time per provider, everything it waits on within one budget.
		 */
		request: method(obj({ provider: ProviderId, model: ModelId, modelRevision: str({ max: 64 }) }), RequestAuth),
		/**
		 * Saves model provider `provider`'s own catalog while its key source is still `token` (`catalogAuth`'s
		 * `keySource`); answers whether it did.
		 */
		saveCatalog: method(obj({ provider: ProviderId, token: str(), catalog: AccountCatalog }), bool()),
		/** Changes metadata only while the row selects `expectedToken`; answers whether it did. */
		settle: method(obj({ provider: ProviderId, expectedToken: str(), change: CredentialChange }), bool()),
		/** This Pi's device id, made at its first use (an OAuth sign-in that sends one). */
		device: method(obj({}), DeviceId),
		/**
		 * The login of every model provider among `among` whose credential can be read, plaintext: what a restore carries
		 * over (the carry-over seals it). Server code of this plugin only, never answered to anyone else.
		 */
		logins: method(obj({ among: arr(ProviderId) }), arr(CarriedLogin)),
		/**
		 * Where a carried login of `providerType` goes among model providers `among` on this Pi, a restored one (see
		 * `LoginPlace`): one already holding it first, then the first whose stored credential can't be used and whose route
		 * is the login's. A working model provider with another key (a credential, an owner's key value), a kept one
		 * and one of another route are never chosen.
		 */
		placeOf: method(
			obj({ providerType: ProviderTypeId, credential: unknown(), signedFor: opt(Route), among: arr(ProviderId) }),
			LoginPlace,
		),
	},
});

/**
 * The login shell's variables the model providers' keys and headers read, as last read (`provider-variables.ts`):
 * those of owners' key and header values and of the models.json entries in force. `read` answers `names`' values now (`values`,
 * memory only), the ones unset or empty (`missing`) and the ones whose changes can't be read now (`stopped`), waiting
 * while one was not read yet since it was named, until the caller's context ends. Server code of this plugin only.
 */
export const ProviderVariables = providersPlugin.local("provider-variables", {
	version: 1,
	params: {},
	members: {
		read: method(obj({ names: arr(str()) }), obj({ values: map(str()), missing: arr(str()), stopped: arr(str()) })),
	},
});

/**
 * A provider's catalog's models: none (no plugin contributes the provider), listed (each chat model, pi-ai's `Model`,
 * with its summary; its image and classifier models apart, `typed`, pi-ai's definitions), or failed (`ModelCatalog`'s
 * failed: its provider's module won't load).
 */
export const ProviderCatalogModels = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("listed"), models: arr(obj({ model: unknown(), info: ModelInfo })), typed: arr(unknown()) }),
	obj({ kind: lit("failed"), message: MessageSchema, details: str() }),
]);

/** A provider's catalog's models (see `ProviderCatalogModels`). */
export type ProviderCatalogModels = Static<typeof ProviderCatalogModels>;

/**
 * The models of pi-ai's provider `providerType`, the same for every account of it (`models`): none while no
 * plugin contributes the provider; listed: its chat models and apart its image and classifier models (pi-ai's shipped ones with pi.dev's newer catalog of it over
 * them, as given: read only), each with its summary; or failed while its provider's module won't load (told as data,
 * `ModelCatalog`'s failed: `message` in the reader's words, `details` the error's own text). Live once its provider's
 * load settled and its saved catalog was read; changes when a refresh brings another catalog. When pi.dev's catalog
 * was last refreshed (`refreshedAt`, `ModelsRefreshedAt`: `none` for a provider pi.dev keeps none of, or while the
 * server fetches no catalog), apart, so a refresh that brings nothing new changes no models; and `refresh`, a check
 * now whatever the last one's time (refused where there is no catalog, and when the check fails). Which catalog the
 * models are (`catalogAt`: pi.dev's `Last-Modified`; when none is in use, the shipped models' generation time), so an
 * account's own catalog built from it (OpenRouter's) knows when it is built from another. Server code of this plugin
 * only (`provider-catalog.ts`).
 */
export const ProviderCatalog = providersPlugin.local("provider-catalog", {
	// `catalogAt`: which pi.dev catalog the models are, for an account's own catalog built from it. 3: `typed`.
	version: 3,
	params: { providerType: ProviderTypeId },
	members: {
		models: ProviderCatalogModels,
		catalogAt: num(),
		refreshedAt: ModelsRefreshedAt,
		refresh: method(obj({})),
	},
});

/**
 * Model provider `provider`'s account at pi-ai's provider `providerType` (its kind's), the same for every holder: its
 * account's models as summaries (`rows`, the rows its `models` list reads: its provider's catalog cut to its account,
 * `ProviderCatalog`, composed with its configuration in pi's order, `compose.ts`; none while it has no row of that
 * provider, its provider is gone or can't be loaded), its image and classifier models (`typed`: its catalog's, never in
 * `rows`), whether they can be listed (`catalog`: failed while its
 * provider's module won't load or its configuration doesn't compose), when they were last refreshed (`refreshedAt`)
 * and a Refresh now (`refresh`; an OpenRouter or Radius login's own catalog once it has one, `account-catalog.ts`, else
 * its provider's), one of them as pi-ai's definition (plain JSON; `null`: it has no such model), the same with its
 * revision and the configuration revision it was composed from (`bound`: a uuidv7 per composed model, what a request
 * is authorized for; both of a chat or a typed model), one chat model's fields with its catalog's (`model`, for Settings), and which composition the
 * definitions are (`defined`: a uuidv7 per composed list, so a worker fetches the models in use again). Live once its
 * provider's catalog is.
 */
export const ModelProviderAccount = providersPlugin.local("model-provider-account", {
	// Its models composed with its configuration: `bound`, `model` and `defined`. 5: `typed`.
	version: 5,
	params: { provider: ProviderId, providerType: ProviderTypeId },
	members: {
		rows: ModelRows,
		typed: arr(TypedModelInfo),
		catalog: ModelCatalog,
		refreshedAt: ModelsRefreshedAt,
		defined: str(),
		refresh: method(obj({})),
		definition: method(obj({ model: ModelId }), unknown()),
		bound: method(obj({ model: ModelId }), union([BoundDefinition, nul()])),
		model: method(obj({ model: ModelId }), union([ModelView, nul()])),
	},
});

/**
 * A model provider's configuration now (`ProviderSetup`): an app-made one (`app`, with its revision and the route it
 * gives), none (the provider's defaults: `NO_CONFIG`, the default route), or for a provider kept from models.json its
 * entry in the newest state at its declaration's layer (`file`: pi's provider entry, checked, read only while the
 * keeper's `settled` holds the thing; `generation` the state it was read from, what a write fences on) or `pending`
 * while it isn't (before the first pass, a refused, held or failed entry, an update not applied yet: unusable).
 */
export const EffectiveSetup = union([
	obj({ kind: lit("app"), config: StoredConfig, revision: ConfigRevision, route: Route }),
	obj({ kind: lit("none") }),
	obj({
		kind: lit("file"),
		entry: map(unknown()),
		layer: ConfigLayer,
		generation: int({ min: 1 }),
		revision: ConfigRevision,
		route: Route,
	}),
	obj({ kind: lit("pending"), reason: MessageSchema }),
]);

/**
 * Keeps one provider per models.json entry (`models-keeper.ts`, the things layer's `keepThingsFrom`): the declarations
 * in force (contributed to `KeptDeclarations`, for policy to judge) and the things whose entry is in force and applied
 * (`settled`: a kept provider's setup is `file` only while it holds the thing). Server code of this plugin only.
 */
export const ModelsKeeper = providersPlugin.local("models-keeper", {
	version: 1,
	params: {},
	members: { declarations: arr(KeptDeclaration), settled: arr(ThingId) },
});

/** A model provider's configuration now (see `EffectiveSetup`). */
export type EffectiveSetup = Static<typeof EffectiveSetup>;

/**
 * Model provider `provider`'s configuration now, the one value its account composes from, its kind's object shows and
 * a request's revision is checked against (`provider-setup.ts`). Server code of this plugin only.
 */
export const ProviderSetup = providersPlugin.local("provider-setup", {
	version: 1,
	params: { provider: ProviderId },
	members: { setup: EffectiveSetup },
});

/**
 * Which model providers reach some agents, nearest last, whether the list is complete (each listed one's rows in), the
 * listed ones' rows in that order and their kinds by provider (what `SessionModels.list` and `definition` read).
 */
export const ProviderSet = obj({
	complete: bool(),
	providers: arr(ProviderId),
	rows: arr(ProviderRows),
	kinds: map(KindName),
});

/** Which model providers reach some agents (see `ProviderSet`). */
export type ProviderSet = Static<typeof ProviderSet>;

/** The listed providers in their order, nearest last. */
export const ListedOrder = ordered(ListedProvider, { key: ["provider"], order: ["at"] });

/**
 * The model providers some agents in `workspace` may Use (`agents`, as `SessionModels` names them): one computation
 * over one view of their answers, for every holder of `SessionModels` with the same params.
 */
export const SessionModelSet = providersPlugin.local("session-model-set", {
	// Keyed by a workspace and which agents there; the set one member, the listed providers an ordered member.
	version: 3,
	params: { workspace: WorkspaceId, agents: oneOf("own", "new") },
	members: { set: ProviderSet, listed: ListedOrder },
});
