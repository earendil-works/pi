// The providers plugin's contract for server code (`@earendil-works/p4/v1/server/providers`): the sign-in flows
// (`CredentialFlows`, a registry other plugins add flows to: the MCP server's) and the people's attempts
// (`CredentialSignIns`, one object per person), pi-ai's providers the built-in kinds sign in with, each loaded at its
// first use (`ModelProviderTypes`), where a model provider kind defines its models (`ModelDefinitions`), whether a
// model provider list offers a model (`listOffers`), and the logins following an environment variable (`EnvLogins`).
// The model providers' store, one provider's account models and the computation of which model providers reach some
// agents are the plugin's own (`own.server.ts`).

import {
	type AuthEvent,
	type AuthPrompt,
	arr,
	bool,
	type Ctx,
	type JsonValue,
	type KindName,
	type MessageData,
	method,
	nul,
	obj,
	opt,
	type P4Principal,
	PersonId,
	type Provider,
	str,
	type TableItem,
	ThingId,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import {
	Attempt,
	AttemptId,
	FlowName,
	LoginSource,
	type ModelId,
	PromptId,
	type ProviderId,
	type ProviderTypeId,
} from "./contract.ts";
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

/**
 * A finished sign-in, adopted: its flow, the thing it signed in for (`null`: none), its credential, and where the
 * credential comes from when server code held it with a source (`hold`; none: used as stored).
 */
export const Adopted = obj({
	flow: FlowName,
	thing: union([ThingId, nul()]),
	credential: unknown(),
	source: opt(LoginSource),
});

/**
 * Person `person`'s sign-ins (`person`: their id), in memory: the one running (`attempt`) and the credentials of
 * finished ones, each waiting for a while for the make or sign-in again that adopts it. Server code only, with the
 * caller's own person: `CredentialSignIn` forwards a person's page to their own object; a kind starts
 * and adopts a sign-in for its thing behind the thing's tick.
 */
export const CredentialSignIns = providersPlugin.local("credential-sign-ins", {
	// 2: a sign-in for a thing (`start`'s `thing`, an attempt's); 3: a held sign-in's `source`.
	version: 3,
	params: { person: PersonId },
	members: {
		/** The person's current sign-in: running, finished (its credential waiting), or ended; `null`: none. */
		attempt: union([Attempt, nul()]),
		/**
		 * Starts a sign-in of `flow` by `method` (for `thing`, when the flow signs in for one: its kind's server code,
		 * after its tick), ending the unfinished one; answers its id.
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
		/**
		 * Holds `credential` of `flow` as a finished sign-in of this person, for server code's own make, with where it
		 * comes from (`source`: an environment variable its key follows; none: used as stored); its id.
		 */
		hold: method(obj({ flow: FlowName, credential: unknown(), source: opt(LoginSource) }), AttemptId),
	},
});

/**
 * The model providers whose key follows an environment variable (their source, `LoginSource`), for the server code
 * that follows those variables (the login import, which makes such logins). `variables`: the variables they follow.
 * `keyChanged`: variable `variable` now holds `key`, and every login following it that holds another key takes it, at
 * its credential's place as a rotation does, so a sign-in again meanwhile keeps its own; whether one did. Keys are
 * compared on the server only and never logged. `notFollowed`: the variables whose changes are not picked up now, all
 * of them (until the server starts again; kept in memory only): their logins keep their last key, and their `source`
 * says so (`followed` false). Server code only.
 */
export const EnvLogins = providersPlugin.local("env-logins", {
	version: 1,
	params: {},
	members: {
		variables: method(obj({}), arr(str())),
		keyChanged: method(obj({ variable: str(), key: str({ min: 1 }) }), bool()),
		notFollowed: method(obj({ variables: arr(str()) })),
	},
});
