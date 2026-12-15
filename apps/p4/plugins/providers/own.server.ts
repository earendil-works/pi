// The providers plugin's own names for its server facet, which its facets share: not its public API (its contract
// files), so no other plugin imports them.

import {
	arr,
	type Brand,
	bool,
	KindName,
	lit,
	MessageSchema,
	map,
	method,
	nul,
	num,
	obj,
	oneOf,
	ordered,
	PersonId,
	queries,
	type Static,
	str,
	union,
	unknown,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { AttemptId, FlowName } from "@earendil-works/p4/v1/auth";
import { AccountCatalog } from "./catalog-models.ts";
import {
	ListedProvider,
	LoginSource,
	ModelCatalog,
	ModelId,
	ModelInfo,
	ModelsRefreshedAt,
	PromptCache,
	PromptCacheChange,
	ProviderId,
	ProviderRows,
	ProviderTypeId,
	RequestAuth,
	SignInMethod,
} from "./contract.ts";
import { ModelRows } from "./model-rows.ts";
import { providersPlugin } from "./plugin.ts";
import { CredentialChange } from "./stored-credential.ts";

/** A credential used as stored: the source of a row with no variable, and of a model provider with no row. */
export const STORED: LoginSource = { kind: "stored" };

/**
 * A model provider as its many holders read it: its thing, its pi-ai provider, how it signed in, whether its last
 * refresh worked, the ids of its account's models (`null`: all of its provider's), where its credential comes from,
 * and its prompt cache settings. Never the credential.
 */
export const ModelProviderRow = obj({
	provider: ProviderId,
	providerType: ProviderTypeId,
	method: SignInMethod,
	status: oneOf("signedIn", "signInAgain"),
	models: union([arr(ModelId), nul()]),
	source: LoginSource,
	promptCache: PromptCache,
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
 * A model provider's login as a restore carries it (`ModelProviderStore.logins`): its thing, its pi-ai provider, the
 * variable its key follows (`""`: none) and its credential, plaintext (pi-ai's, JSON).
 */
export const CarriedLogin = obj({
	provider: ProviderId,
	providerType: ProviderTypeId,
	variable: str(),
	credential: unknown(),
});

/** A model provider's login as a restore carries it (see `CarriedLogin`). */
export type CarriedLogin = Static<typeof CarriedLogin>;

/**
 * Where a carried login goes on a restored Pi (`ModelProviderStore.placeOf`): a model provider of its provider type that
 * holds it already (`holds`), one of that type whose credential can't be used (`signInAgain`: the carried login goes
 * there), or none (`none`: a new model provider gets it).
 */
export const LoginPlace = union([
	obj({ kind: lit("holds"), provider: ProviderId }),
	obj({ kind: lit("signInAgain"), provider: ProviderId }),
	obj({ kind: lit("none") }),
]);

/** Where a carried login goes on a restored Pi (see `LoginPlace`). */
export type LoginPlace = Static<typeof LoginPlace>;

/**
 * Every built-in model provider, keyed by thing id: its Secrets token, model ids, and its request auth, refreshed here
 * and only here. Server code of this plugin only: it checks no caller (the things layer admits them).
 */
export const ModelProviderStore = providersPlugin.local("model-providers", {
	// A login's own model catalog: `tokens`, `catalogs` and `saveCatalog`.
	version: 12,
	params: {},
	members: {
		/** The variables whose changes are not picked up now (`setNotFollowed`), in memory only. */
		notFollowed: arr(str()),
		/**
		 * Model provider `provider`'s row (`one`) and the rows following an environment variable, by variable then
		 * provider (`following`, read whole), each without its Secrets token.
		 */
		rows: queries(ModelProviderRow, { one: obj({ provider: ProviderId }), following: obj({}) }),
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
		/** Selects a finished sign-in of the same provider type, replacing the old secret and its source. */
		replace: method(ProviderSignInInput),
		/** Changes model provider `provider`'s prompt cache settings (the fields given); answers them as committed. */
		setPromptCache: method(obj({ provider: ProviderId, change: PromptCacheChange }), PromptCache),
		/** Removes a model provider's row and its own catalog. Safe to repeat. */
		remove: method(obj({ provider: ProviderId })),
		/** One request's auth for model provider `provider`, refreshed here when it expired (one refresh at a time). */
		authorize: method(obj({ provider: ProviderId }), RequestAuth),
		/** Saves model provider `provider`'s own catalog while its row still selects `token`; answers whether it did. */
		saveCatalog: method(obj({ provider: ProviderId, token: str(), catalog: AccountCatalog }), bool()),
		/** Changes metadata only while the row selects `expectedToken`; answers whether it did. */
		settle: method(obj({ provider: ProviderId, expectedToken: str(), change: CredentialChange }), bool()),
		/**
		 * Variable `variable` now holds `key`: every login following it that holds another key takes it as a new secret,
		 * selected only while it still selects the one compared, so a sign-in again meanwhile keeps its own (a new secret,
		 * so its own catalog is fetched again); whether one did (`changed`), and whether one still following it could not
		 * (`failed`: the vault failed, say).
		 */
		keyChanged: method(
			obj({ variable: str({ min: 1 }), key: str({ min: 1 }) }),
			obj({ changed: bool(), failed: bool() }),
		),
		/** Sets the variables whose changes are not picked up now (the follower's watch failed): all of them. */
		setNotFollowed: method(obj({ variables: arr(str()) })),
		/** This Pi's device id, made at its first use (an OAuth sign-in that sends one). */
		device: method(obj({}), DeviceId),
		/**
		 * The login of every model provider among `among` whose credential can be read, plaintext: what a restore carries
		 * over (the carry-over seals it). Server code of this plugin only, never answered to anyone else.
		 */
		logins: method(obj({ among: arr(ProviderId) }), arr(CarriedLogin)),
		/**
		 * Where a carried login of `providerType` (following `variable`, `""`: none) goes among model providers `among` on
		 * this Pi, a restored one (see `LoginPlace`): one already holding it from the same source first, then one holding
		 * it from another (it takes the carried source), then one whose credential can't be used, following the same
		 * variable before the others. `match` `variable` takes only one holding it from the same source or one that can't
		 * be used following its variable; `own` also one holding it from another source; `any` also one that can't be used
		 * following another variable. A working model provider with another credential is never chosen: a new one is made.
		 */
		placeOf: method(
			obj({
				providerType: ProviderTypeId,
				variable: str(),
				credential: unknown(),
				among: arr(ProviderId),
				match: oneOf("variable", "own", "any"),
			}),
			LoginPlace,
		),
	},
});

/**
 * A provider's catalog's models: none (no plugin contributes the provider), listed (each model, pi-ai's `Model`, with
 * its summary), or failed (`ModelCatalog`'s failed: its provider's module won't load).
 */
export const ProviderCatalogModels = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("listed"), models: arr(obj({ model: unknown(), info: ModelInfo })) }),
	obj({ kind: lit("failed"), message: MessageSchema, details: str() }),
]);

/** A provider's catalog's models (see `ProviderCatalogModels`). */
export type ProviderCatalogModels = Static<typeof ProviderCatalogModels>;

/**
 * The chat models of pi-ai's provider `providerType`, the same for every account of it (`models`): none while no
 * plugin contributes the provider; listed: its models (pi-ai's shipped ones with pi.dev's newer catalog of it over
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
	// `catalogAt`: which pi.dev catalog the models are, for an account's own catalog built from it.
	version: 2,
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
 * account's models as summaries (`rows`, the rows its `models` list reads, cut from its provider's catalog,
 * `ProviderCatalog`; none while it has no row of that provider, its provider is gone or can't be loaded), whether they
 * can be listed (`catalog`: failed while its provider's module won't load), when they were last refreshed
 * (`refreshedAt`) and a Refresh now (`refresh`; an OpenRouter or Radius login's own catalog once it has one,
 * `account-catalog.ts`, else its provider's), and one of them as pi-ai's definition (plain JSON; `null`: it has no
 * such model). Live once its provider's catalog is.
 */
export const ModelProviderAccount = providersPlugin.local("model-provider-account", {
	// When its models were last refreshed and a Refresh: its own catalog's (OpenRouter, Radius) or its provider's.
	version: 3,
	params: { provider: ProviderId, providerType: ProviderTypeId },
	members: {
		rows: ModelRows,
		catalog: ModelCatalog,
		refreshedAt: ModelsRefreshedAt,
		refresh: method(obj({})),
		definition: method(obj({ model: ModelId }), unknown()),
	},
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
