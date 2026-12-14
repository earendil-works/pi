// The providers plugin's own names for its server facet, which its facets share: not its public API (its contract
// files), so no other plugin imports them.

import {
	arr,
	type Brand,
	bool,
	KindName,
	lit,
	map,
	method,
	nul,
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
import {
	ListedProvider,
	LoginSource,
	ModelId,
	ModelInfo,
	ProviderId,
	ProviderRows,
	ProviderTypeId,
	RequestAuth,
	SignInMethod,
} from "./contract.ts";
import { providersPlugin } from "./plugin.ts";
import { CredentialChange } from "./stored-credential.ts";

/** A credential used as stored: the source of a row with no variable, and of a model provider with no row. */
export const STORED: LoginSource = { kind: "stored" };

/**
 * A model provider as its many holders read it: its thing, its pi-ai provider, how it signed in, whether its last
 * refresh worked, the ids of its account's models (`null`: all of its provider's), and where its credential comes from.
 * Never the credential.
 */
export const ModelProviderRow = obj({
	provider: ProviderId,
	providerType: ProviderTypeId,
	method: SignInMethod,
	status: oneOf("signedIn", "signInAgain"),
	models: union([arr(ModelId), nul()]),
	source: LoginSource,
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
	// 5: a row's `source`, the variables not followed; 6: `create` and `replace` take a finished sign-in's attempt;
	// 7: `keyChanged` says what failed, `rows.following` the rows following a variable.
	// 8: Global Radius's own credential and the Radius plugin's provider over it.
	// 9: model providers' own logins only again.
	// 10: logins and placeOf (a restore's carry-over), over the model providers given.
	version: 10,
	params: {},
	members: {
		/** The variables whose changes are not picked up now (`setNotFollowed`), in memory only. */
		notFollowed: arr(str()),
		/**
		 * Model provider `provider`'s row (`one`) and the rows following an environment variable, by variable then
		 * provider (`following`, read whole), each without its Secrets token.
		 */
		rows: queries(ModelProviderRow, { one: obj({ provider: ProviderId }), following: obj({}) }),
		/** Selects the maker's finished sign-in for a new model provider. */
		create: method(ProviderSignInInput),
		/** Selects a finished sign-in of the same provider type, replacing the old secret and its source. */
		replace: method(ProviderSignInInput),
		/** Removes a model provider's row. Safe to repeat. */
		remove: method(obj({ provider: ProviderId })),
		/** One request's auth for model provider `provider`, refreshed here when it expired (one refresh at a time). */
		authorize: method(obj({ provider: ProviderId }), RequestAuth),
		/** Changes metadata only while the row selects `expectedToken`; answers whether it did. */
		settle: method(obj({ provider: ProviderId, expectedToken: str(), change: CredentialChange }), bool()),
		/**
		 * Variable `variable` now holds `key`: every login following it that holds another key takes it, at its
		 * credential's token as a rotation, so a sign-in again meanwhile keeps its own; whether one did (`changed`), and
		 * whether one still following it could not (`failed`: the vault failed, say).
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
 * Model provider `provider`'s account at pi-ai's provider `providerType` (its kind's), the same for every holder: its
 * pi-ai provider, its provider's name, its account's models as pi-ai's definitions (plain JSON) and as summaries;
 * `null` while it has no row of that provider (or its provider is gone). Live once its provider is loaded.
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
	// 2: keyed by a workspace and which agents there, the set one member. 3: the listed providers as an ordered member.
	version: 3,
	params: { workspace: WorkspaceId, agents: oneOf("own", "new") },
	members: { set: ProviderSet, listed: ListedOrder },
});
