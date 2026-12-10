// The providers plugin's server-side contract: the model providers' store (`ModelProviderStore`: each one's opaque Secrets
// token, its account's model ids, the refresh lease, its request auth), the sign-in flows (`CredentialFlows`,
// a registry: one entry per flow) and the people's attempts (`CredentialSignIns`, one object per person), pi-ai's
// providers the built-in kinds sign in with, each loaded at its first use (`ModelProviderTypes`, this plugin's own
// registry), one model provider's
// account models (`ModelProviderAccount`), and the one computation of which model providers reach some agents in a
// workspace (`SessionModelSet`). Server code of this plugin only (the flows registry is the extension point other
// plugins add flows to: the MCP server's).

import {
	type AuthEvent,
	type AuthPrompt,
	arr,
	type Brand,
	bool,
	type Ctx,
	EpochMs,
	type JsonValue,
	KindName,
	type MessageData,
	map,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type P4Principal,
	PersonId,
	type Provider,
	queries,
	type Static,
	str,
	type TableItem,
	ThingId,
	union,
	unknown,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	Attempt,
	AttemptId,
	FlowName,
	ModelId,
	ModelInfo,
	PromptId,
	ProviderId,
	ProviderRows,
	ProviderTypeId,
	RequestAuth,
	SignInMethod,
} from "./contract.ts";
import { providersPlugin } from "./plugin.ts";

export { listOffers } from "./list-offers.ts";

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

/** What a flow asks and tells the person while it runs (pi-ai's login interaction). */
export type CredentialInteraction = {
	readonly signal: AbortSignal;
	prompt(prompt: AuthPrompt): Promise<string>;
	notify(event: AuthEvent): void;
};

/** One way a flow signs in: its id (`"oauth"`, `"api_key"`) and its label. */
export type CredentialMethod = { readonly method: string; readonly label: MessageData };

/**
 * A sign-in flow: its name (a kind's flow is named as the kind, `flowOf`), how it signs in, and running it by `method`
 * (for `thing`, when the flow signs in for one: an MCP server; else `null`), which answers the credential (JSON, held
 * on the server until a make or a sign-in again adopts it). A person's page starts only a sign-in for no thing; one for
 * a thing is started by its kind's server code (`CredentialSignIns.start`), behind the thing's own tick, so a flow
 * checks no person. An attempt makes nothing: whoever adopts it checks the person may (a make's Make, a tick).
 */
export type CredentialFlow = {
	readonly flow: FlowName;
	readonly methods: readonly CredentialMethod[];
	run(
		interaction: CredentialInteraction,
		options: { readonly method: string; readonly thing: ThingId | null },
		ctx: Ctx<P4Principal>,
	): Promise<JsonValue>;
};

/** The sign-in flows, by flow name: one entry per flow; the first by plugin name wins, a duplicate is reported. */
export const CredentialFlows = providersPlugin.registry<
	readonly CredentialFlow[],
	ReadonlyMap<FlowName, TableItem<CredentialFlow>>
>("credential-flows", {
	// 2: `run` gets the attempt's `thing`.
	version: 2,
});

/** A finished sign-in, adopted: its flow, the thing it signed in for (`null`: none), and its credential. */
export const Adopted = obj({ flow: FlowName, thing: union([ThingId, nul()]), credential: unknown() });

/**
 * Person `person`'s sign-ins (`person`: their id), in memory: the one running (`attempt`) and the credentials of
 * finished ones, each waiting for a while for the make or sign-in again that adopts it. Server code only, with the
 * caller's own person (`/v1/server`): `CredentialSignIn` forwards a person's page to their own object; a kind starts
 * and adopts a sign-in for its thing behind the thing's tick.
 */
export const CredentialSignIns = providersPlugin.local("credential-sign-ins", {
	// 2: a sign-in for a thing (`start`'s `thing`, an attempt's).
	version: 2,
	params: { person: PersonId },
	members: {
		/** The person's current sign-in: running, finished (its credential waiting), or ended; `null`: none. */
		attempt: union([Attempt, nul()]),
		/**
		 * Starts a sign-in of `flow` by `method` (for `thing`, when the flow signs in for one: its kind's server code, after
		 * its tick), ending the unfinished one; answers its id.
		 */
		start: method(obj({ flow: FlowName, method: str(), thing: opt(ThingId) }), AttemptId),
		/** Answers the running sign-in's question `prompt`. */
		answer: method(obj({ prompt: PromptId, value: str({ max: 100_000 }) })),
		/** Ends sign-in `attempt` (a finished one's credential is dropped). */
		cancel: method(obj({ attempt: AttemptId })),
		/**
		 * Takes finished sign-in `attempt`'s credential, once (for the thing that will keep it): refused for an attempt
		 * this person has not finished, used or let run out, and (left in place) for one of another flow than `flow` or
		 * for another thing than `thing` when given (`null`: for none).
		 */
		adopt: method(obj({ attempt: AttemptId, flow: opt(FlowName), thing: opt(union([ThingId, nul()])) }), Adopted),
		/** Holds `credential` of `flow` as a finished sign-in of this person, for server code's own make; its id. */
		hold: method(obj({ flow: FlowName, credential: unknown() }), AttemptId),
	},
});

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

/**
 * The model providers some agents in `workspace` may Use (`agents`, as `SessionModels` names them): one computation over
 * one view of their answers, for every holder of `SessionModels` with the same params.
 */
export const SessionModelSet = providersPlugin.local("session-model-set", {
	// 2: keyed by a workspace and which agents there, the set one member.
	version: 2,
	params: { workspace: WorkspaceId, agents: oneOf("own", "new") },
	members: { set: ProviderSet },
});
