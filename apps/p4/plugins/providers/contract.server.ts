// The providers plugin's server-side contract: the model providers' store (`ModelProviderStore`: each one's opaque Secrets
// token and revision, its account's model ids, the refresh lease, its request auth), the sign-in flows (`CredentialFlows`,
// a registry: one entry per flow) and the people's attempts (`CredentialSignIns`, one object per person), pi-ai's
// providers the built-in kinds sign in with, each loaded at its first use (`ModelProviderTypes`, this plugin's own
// registry), one model provider's
// account models (`ModelProviderAccount`), and the one computation of which model providers reach a session's agent or
// a new session's agents (`SessionModelSet`, `NewSessionModelSet`). Server code of this plugin only (the flows registry is the extension
// point MCP and Radius sign-ins add flows to later).

import {
	type AuthEvent,
	type AuthPrompt,
	arr,
	bool,
	type Ctx,
	defineRegistry,
	int,
	type JsonValue,
	local,
	type MessageData,
	map,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type P4Principal,
	type Provider,
	queries,
	type Static,
	str,
	type TableItem,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { Attempt, ModelInfo, ProviderRows, RequestAuth, SignInMethod } from "./contract.ts";

/**
 * A model provider as its many holders read it: its thing, its provider, how it signed in, whether its last refresh
 * worked, and the ids of its account's models (`null`: all of its provider's). Never the credential.
 */
export const ModelProviderRow = obj({
	thing: str(),
	provider: str(),
	method: SignInMethod,
	status: oneOf("signedIn", "signInAgain"),
	models: union([arr(str()), nul()]),
});

/** A model provider as its many holders read it (see `ModelProviderRow`). */
export type ModelProviderRow = Static<typeof ModelProviderRow>;

/** Provider metadata that may be updated while the row remains at the Secrets revision the writer read. */
export const ProviderChange = obj({
	method: opt(SignInMethod),
	holder: opt(str()),
	failedAt: opt(int()),
	models: opt(union([arr(str()), nul()])),
});

/** A conditional provider metadata update (see `ProviderChange`). */
export type ProviderChange = Static<typeof ProviderChange>;

/**
 * Every model provider of a built-in kind, keyed by its thing's id: its Secrets token and revision, its account's model
 * ids, and its request auth, refreshed here and only here. Server code of this plugin only: it checks
 * no caller (the things layer admits them).
 */
export const ModelProviderStore = local("providers.model-providers", {
	version: 3,
	params: {},
	members: {
		/** Model provider `thing`'s row, without its Secrets token or revision. */
		rows: queries(ModelProviderRow, { one: obj({ thing: str() }) }),
		/** Stores a new model provider's credential in Pi's fixed file vault. */
		create: method(obj({ thing: str(), provider: str(), credential: unknown() })),
		/** Replaces a model provider's credential, of the same provider (a sign-in again; another account allowed). */
		replace: method(obj({ thing: str(), provider: str(), credential: unknown() })),
		/** Removes a model provider's row. Safe to repeat. */
		remove: method(obj({ thing: str() })),
		/** One request's auth for model provider `thing`, refreshed here when it expired (one refresh at a time). */
		authorize: method(obj({ thing: str() }), RequestAuth),
		/** Changes model provider `thing`'s metadata while its row is still at `expectedRevision`. */
		settle: method(obj({ thing: str(), expectedRevision: str(), change: ProviderChange })),
		/** Reserves safe metadata before replacing a credential in Secrets. */
		prepareCredential: method(
			obj({
				operation: str(),
				kind: oneOf("signIn", "refresh"),
				thing: str(),
				expectedRevision: str(),
				change: ProviderChange,
			}),
			union([obj({ kind: oneOf("prepared") }), obj({ kind: oneOf("busy") }), obj({ kind: oneOf("changed") })]),
		),
		/** Settles metadata for a prepared credential write already committed as `revision` in Secrets. */
		settleCredential: method(
			obj({
				operation: str(),
				kind: oneOf("signIn", "refresh"),
				thing: str(),
				expectedRevision: str(),
				revision: str(),
				change: ProviderChange,
			}),
		),
		/** Cancels one exact credential replacement that did not commit in Secrets. */
		cancelCredential: method(obj({ thing: str(), operation: str() })),
		/** This Pi's device id, made at its first use (an OAuth sign-in that sends one). */
		device: method(obj({}), str()),
	},
});

/**
 * A pi-ai provider the built-in kinds sign in, refresh and list models with: its id, its name, and loading it (its
 * module imported at the first call, the same provider answered after it), so the server holds only the providers
 * in use.
 */
export type ModelProviderType = {
	readonly id: string;
	readonly name: string;
	load(): Promise<Provider>;
};

/** pi-ai's providers the built-in kinds use, by provider id (the first by plugin name wins). */
export const ModelProviderTypes = defineRegistry<
	readonly ModelProviderType[],
	ReadonlyMap<string, TableItem<ModelProviderType>>
>("providers.model-provider-types", { version: 1 });

/**
 * Where a model provider kind's models are defined: its kind's name, and model `model` of its thing `thing` as pi-ai's
 * definition (plain JSON), as the thing's account has it now (`undefined`: it has no such model). `SessionModels`
 * answers a session's worker from it, for every kind implementing the interface (a built-in kind's entry reads its
 * account; a test kind's or a third party's its own data).
 */
export type ModelDefinitionSource = {
	readonly kind: string;
	definition(thing: string, model: string, ctx: Ctx<P4Principal>): Promise<JsonValue | undefined>;
};

/** The model definitions by kind name: one entry per kind; the first by plugin name wins, a duplicate is reported. */
export const ModelDefinitions = defineRegistry<
	readonly ModelDefinitionSource[],
	ReadonlyMap<string, TableItem<ModelDefinitionSource>>
>("providers.model-definitions", { version: 1 });

/** What a flow asks and tells the person while it runs (pi-ai's login interaction). */
export type CredentialInteraction = {
	readonly signal: AbortSignal;
	prompt(prompt: AuthPrompt): Promise<string>;
	notify(event: AuthEvent): void;
};

/** One way a flow signs in: its id (`"oauth"`, `"api_key"`) and its label. */
export type CredentialMethod = { readonly method: string; readonly label: MessageData };

/**
 * A sign-in flow: its name (a model provider kind's flow is named as the kind), how it signs in, and running it, which
 * answers the credential (JSON, held on the server until a make or a sign-in again adopts it).
 */
export type CredentialFlow = {
	readonly flow: string;
	readonly methods: readonly CredentialMethod[];
	run(
		interaction: CredentialInteraction,
		options: { readonly method: string },
		ctx: Ctx<P4Principal>,
	): Promise<JsonValue>;
};

/** The sign-in flows, by flow name: one entry per flow; the first by plugin name wins, a duplicate is reported. */
export const CredentialFlows = defineRegistry<
	readonly CredentialFlow[],
	ReadonlyMap<string, TableItem<CredentialFlow>>
>("providers.credential-flows", { version: 1 });

/** A finished sign-in, adopted: its flow and its credential. */
export const Adopted = obj({ flow: str(), credential: unknown() });

/**
 * Person `person`'s sign-ins (`person`: their id), in memory: the one running (`attempt`) and the credentials of
 * finished ones, each waiting for a while for the make or sign-in again that adopts it. Server code of this plugin
 * only: `CredentialSignIn` forwards a person's page to their own object.
 */
export const CredentialSignIns = local("providers.credential-sign-ins", {
	version: 1,
	params: { person: str() },
	members: {
		/** The person's current sign-in: running, finished (its credential waiting), or ended; `null`: none. */
		attempt: union([Attempt, nul()]),
		/** Starts a sign-in of `flow` by `method`, ending the unfinished one; answers its id. */
		start: method(obj({ flow: str(), method: str() }), str()),
		/** Answers the running sign-in's question `prompt`. */
		answer: method(obj({ prompt: str(), value: str({ max: 100_000 }) })),
		/** Ends sign-in `attempt` (a finished one's credential is dropped). */
		cancel: method(obj({ attempt: str() })),
		/**
		 * Takes finished sign-in `attempt`'s credential, once (for the thing that will keep it): refused for an attempt
		 * this person has not finished, used or let run out.
		 */
		adopt: method(obj({ attempt: str() }), Adopted),
		/** Holds `credential` of `flow` as a finished sign-in of this person, for server code's own make; its id. */
		hold: method(obj({ flow: str(), credential: unknown() }), str()),
	},
});

/**
 * Model provider `thing`'s account at pi-ai's provider `provider` (its kind's), the same for every holder: its
 * provider, its provider's name, its account's models as pi-ai's definitions (plain JSON) and as summaries; `null`
 * while it has no row of that provider (or its provider is gone). Live once its provider is loaded.
 */
export const ModelProviderAccount = local("providers.model-provider-account", {
	version: 1,
	params: { thing: str(), provider: str() },
	members: {
		account: union([
			nul(),
			obj({ provider: str(), providerName: str(), models: arr(unknown()), infos: arr(ModelInfo) }),
		]),
	},
});

/**
 * Which model providers reach agents, nearest last, whether the list is complete (each listed one's rows in), the
 * listed ones' rows in that order and their kinds by thing (what `SessionModels.list` and `definition` read).
 */
const ProviderSet = { complete: bool(), providers: arr(str()), rows: arr(ProviderRows), kinds: map(str()) };

/** The model providers session `session`'s agent may Use: one computation for every holder of `SessionModels`. */
export const SessionModelSet = local("providers.session-model-set", {
	version: 1,
	params: { session: str() },
	members: ProviderSet,
});

/**
 * The model providers a new session's agents in `workspace` would get: one computation for every holder of
 * `NewSessionModels` there.
 */
export const NewSessionModelSet = local("providers.new-session-model-set", {
	version: 1,
	params: { workspace: str() },
	members: ProviderSet,
});
