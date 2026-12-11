// The providers plugin's contract (`@earendil-works/p4/v1/providers`, target §7, §14): the model provider interface
// (`pi.providers.model-provider`, `ModelProviderV1`) with one kind per pi-ai built-in provider (`pi.providers.<id>`), a
// model's summary as pickers show it, and `SessionModels`, which model providers some agents in a workspace may Use: a
// session's own agents, or a new session's agents there. A finished sign-in's credential stays on the server; only its
// attempt id reaches a make. One model provider's model rows and the sign-in a person runs before a model provider
// exists are the plugin's own (`own.ts`).

import {
	arr,
	type Brand,
	bool,
	editor,
	type IdOf,
	type KindName,
	lit,
	MessageSchema,
	map,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	ThingId,
	union,
	unknown,
	viewer,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { messages } from "./messages.ts";
import { providersPlugin } from "./plugin.ts";

export { BUILT_IN_PROVIDERS, providerTypeOf } from "./kinds.ts";
// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** A model's id within its model provider (pi-ai's `Model.id`): made where pi-ai's models become a provider's. */
export type ModelId = Brand<string, "pi.providers.model">;
export const ModelId = str<ModelId>();

/** A pi-ai provider's id (`anthropic`): what a built-in kind signs in, refreshes and lists models with. */
export type ProviderTypeId = Brand<string, "pi.providers.providerType">;
export const ProviderTypeId = str<ProviderTypeId>();

/** A sign-in attempt's id: made when the attempt starts (or is held for server code's make). */
export type AttemptId = Brand<string, "pi.providers.attempt">;
export const AttemptId = str<AttemptId>();

/**
 * A sign-in flow's name (a kind's flow is named as the kind: a model provider kind's, the MCP server's): made where the
 * flow is contributed.
 */
export type FlowName = Brand<string, "pi.providers.flow">;
export const FlowName = str<FlowName>();

/**
 * The sign-in flow of kind `Kind` (a model provider kind, the MCP server): named as the kind (the name is made here).
 *
 */
export function flowOf(Kind: { readonly name: KindName }): FlowName {
	return Kind.name as string as FlowName;
}

/** A sign-in's question's id: made when the sign-in asks it. */
export type PromptId = Brand<string, "pi.providers.prompt">;
export const PromptId = str<PromptId>();

/** How a model provider signs in: an API key (perhaps with provider settings) or OAuth. */
export const SignInMethod = oneOf("api_key", "oauth");

/** How a model provider signs in (see `SignInMethod`). */
export type SignInMethod = Static<typeof SignInMethod>;

/**
 * Where a model provider's credential comes from: `stored`, the one its sign-in stored (an OAuth sign-in, a key typed
 * or copied), used as it is; `env`, an API key copied from environment variable `variable` of the login shell on the
 * server's machine, which the server keeps following (a change there replaces the stored copy).
 */
export const LoginSource = union([obj({ kind: lit("stored") }), obj({ kind: lit("env"), variable: str() })]);

/** Where a model provider's credential comes from (see `LoginSource`). */
export type LoginSource = Static<typeof LoginSource>;

/**
 * Where a model provider's credential comes from, as everyone let in on it sees it: `LoginSource`, and for a key from
 * a variable whether the server follows it now (`followed` false: its watch of the login shell failed, so changes there
 * are not picked up until the server starts again; the login keeps its last key).
 */
export const LoginSourceInfo = union([
	obj({ kind: lit("stored") }),
	obj({ kind: lit("env"), variable: str(), followed: bool() }),
]);

/** Where a model provider's credential comes from, as everyone let in on it sees it (see `LoginSourceInfo`). */
export type LoginSourceInfo = Static<typeof LoginSourceInfo>;

/** A model's prices per million tokens: input, output, cache reads and writes. */
export const ModelCost = obj({ input: num(), output: num(), cacheRead: num(), cacheWrite: num() });

/**
 * A model's summary, as pickers, `models__list` and the Settings part show it (one model's definition: `definition`).
 */
export const ModelInfo = obj({
	model: ModelId,
	name: str(),
	reasoning: bool(),
	contextWindow: num(),
	cost: ModelCost,
});

/** A model's summary (see `ModelInfo`). */
export type ModelInfo = Static<typeof ModelInfo>;

/**
 * What everyone let in on a model provider sees: its pi-ai provider (`providerType` its id, `providerName` its name,
 * "Anthropic"), how it signed in, whether its credential needs sign-in again (`signInAgain`), and its account's models.
 */
export const ModelProviderInfo = obj({
	providerType: ProviderTypeId,
	providerName: str(),
	method: SignInMethod,
	status: oneOf("signedIn", "signInAgain"),
	models: arr(ModelInfo),
});

/** What everyone let in on a model provider sees (see `ModelProviderInfo`). */
export type ModelProviderInfo = Static<typeof ModelProviderInfo>;

/** One model request's auth (pi-ai's `AuthResult`): its key, headers and address, the provider's settings, a label. */
export const RequestAuth = obj({
	auth: obj({ apiKey: opt(str()), headers: opt(map(union([str(), nul()]))), baseUrl: opt(str()) }),
	env: opt(map(str())),
	source: opt(str()),
});

/** One model request's auth (see `RequestAuth`). */
export type RequestAuth = Static<typeof RequestAuth>;

/**
 * A model provider (`pi.providers.model-provider`): `info` for everyone let in on it; Read, for people (Viewer), lets
 * them in (no member: a settings section shows the login that applies to them); Use, for agents (Viewer), gives
 * `authorize` (one request's auth, refreshed on the server when it expired); Manage, for people (Admin's: its maker),
 * gives Read and `signInAgain` (the caller's finished sign-in replaces the credential).
 */
export const ModelProviderV1 = providersPlugin.interface("model-provider", {
	version: 1,
	// Plain: everyone let in sees it.
	state: { info: ModelProviderInfo },
	methods: {
		/** One request's auth, as the provider's credential gives it now (refreshed here when it expired). */
		authorize: method(obj({}), RequestAuth),
		/** The caller's own finished sign-in (`attempt`, of this model provider's flow) replaces its credential. */
		signInAgain: method(obj({ attempt: AttemptId })),
	},
	ticks: {
		// People see a login that applies to them (its plain `info`: the account line, the models): Viewer.
		read: { label: messages.message("tickRead"), for: "people", atLeast: viewer },
		// Agents use a login that comes down at any rung; signing in again is its Admin's (its maker is).
		use: { label: messages.message("tickUse"), for: "agents", gives: ["authorize"], atLeast: viewer },
		manage: { label: messages.message("tickManage"), for: "people", gives: ["read", "signInAgain"] },
	},
});

/** A model provider's id: a thing of any kind implementing `pi.providers.model-provider`. */
export type ProviderId = IdOf<typeof ModelProviderV1>;
export const ProviderId = str<ProviderId>();

/** A model provider kind's make input: the maker's finished sign-in (its attempt id), never a secret. */
export const ModelProviderInput = obj({ attempt: AttemptId });

/**
 * The kind of pi-ai's built-in provider `providerType`, `<plugin>.<id>`: a model provider people make by signing in.
 * Version 2 adds `source` (where its credential comes from, `LoginSourceInfo`), plain: everyone let in sees it, as
 * `info`.
 */
function builtInModelProvider(providerType: string) {
	return providersPlugin
		.thing(providerType, {
			implements: ModelProviderV1,
			version: 1,
			// A person signs in; an agent asks.
			make: { atLeast: editor, for: "people" },
			// The interface's ticks only (target §7: a built-in kind adds none now).
			ticks: {},
			input: ModelProviderInput,
		})
		.evolve((e) => e.addState("source", LoginSourceInfo));
}

/** One kind per pi-ai built-in provider, in `BUILT_IN_PROVIDERS`' order (pinned to pi-ai by a test). */
export const BUILT_IN_MODEL_PROVIDERS = BUILT_IN_PROVIDERS.map(({ providerType }) =>
	builtInModelProvider(providerType),
);

/**
 * One model provider's models as a picker lists them: the model provider (its thing's id), its name as people know it
 * there (`name`: the thing's, "Personal Radius", else its provider's when the thing has none; what tells two logins
 * of one provider apart), its pi-ai provider's name (`providerName`: "Radius") and its account's models.
 */
export const ProviderRows = obj({ provider: ProviderId, name: str(), providerName: str(), models: arr(ModelInfo) });

/** One model provider's models as a picker lists them (see `ProviderRows`). */
export type ProviderRows = Static<typeof ProviderRows>;

/**
 * The model providers some agents in workspace `workspace` may Use, nearest last: `agents` says which, `own` the
 * session `workspace`'s own agents (`agent:S`, for everyone the session's agent thing lets in, `SessionAccess`), `new`
 * a new session's agents there (`NEW_AGENTS`, for everyone present there); the caller knows which (a session's
 * composer and worker `own`, a start screen or a make form `new`), and `own` of a workspace that is no session lists
 * none (no such agents). `complete` once the agents' answers are in and every listed provider has its rows; while not,
 * only providers listed before stay listed (a provider is never listed before its models; what takes away applies at
 * once). The server and a session's own worker of its `own` list (`worker`) also get one model's definition (pi-ai's
 * `Model`) as its provider's account has it now, and the merged rows filtered by a search.
 */
export const SessionModels = providersPlugin.remote("session-models", {
	// 2: keyed by a workspace and which agents there, `NewSessionModels` merged in. 3: the providers' names.
	version: 3,
	params: { workspace: WorkspaceId, agents: oneOf("own", "new") },
	hostAddress: () => Server(),
	admission: obj({}),
	/** `names`: each listed provider's name as its row has it (`ProviderRows`' `name`), by provider. */
	state: { complete: bool(), providers: arr(ProviderId), names: map(str()) },
	methods: {
		/**
		 * Model `model` of model provider `provider` as pi-ai's definition; refused for one not listed or not offered.
		 */
		definition: method(obj({ provider: ProviderId, model: ModelId }), unknown()),
		/**
		 * The listed providers' rows, merged in their order, filtered by provider and model name (each word a prefix).
		 */
		list: method(obj({ query: opt(str({ max: 200 })) }), arr(ProviderRows)),
	},
	ticks: { worker: { gives: ["definition", "list"] } },
});

/** A question a sign-in waits for: text, a secret, one of some options, or a code pasted from the provider's page. */
export const Prompt = union([
	obj({ prompt: PromptId, type: lit("text"), message: str(), placeholder: opt(str()) }),
	obj({ prompt: PromptId, type: lit("secret"), message: str(), placeholder: opt(str()) }),
	obj({
		prompt: PromptId,
		type: lit("select"),
		message: str(),
		// An option's `option` is what an answer to it sends (pi-ai's option id).
		options: arr(obj({ option: str(), label: str(), description: opt(str()) })),
	}),
	obj({ prompt: PromptId, type: lit("manual_code"), message: str(), placeholder: opt(str()) }),
]);

/** A question a sign-in waits for (see `Prompt`). */
export type Prompt = Static<typeof Prompt>;

/** What a sign-in told the person so far: information, an address to open, a device code, progress. */
export const Notice = union([
	obj({ type: lit("info"), message: str(), links: opt(arr(obj({ url: str(), label: opt(str()) }))) }),
	obj({ type: lit("auth_url"), url: str(), instructions: opt(str()) }),
	obj({
		type: lit("device_code"),
		userCode: str(),
		verificationUri: str(),
		intervalSeconds: opt(num()),
		expiresInSeconds: opt(num()),
	}),
	obj({ type: lit("progress"), message: str() }),
]);

/** What a sign-in told the person so far (see `Notice`). */
export type Notice = Static<typeof Notice>;

/**
 * A person's sign-in (one per person at a time), tagged by `status`: `working` (perhaps waiting for an answer to
 * `prompt`), `done` (its credential waits on the server for the make or sign-in again that hands over `attempt`, for a
 * while), or `ended` (failed, expired, interrupted), with its message. `thing` is the thing it signs in for, when its
 * kind started it for one (an MCP server's), else `null`.
 */
export const Attempt = union([
	obj({
		status: lit("working"),
		attempt: AttemptId,
		flow: FlowName,
		method: str(),
		thing: union([ThingId, nul()]),
		prompt: union([Prompt, nul()]),
		notices: arr(Notice),
	}),
	obj({
		status: lit("done"),
		attempt: AttemptId,
		flow: FlowName,
		method: str(),
		thing: union([ThingId, nul()]),
		notices: arr(Notice),
	}),
	obj({
		status: lit("ended"),
		attempt: AttemptId,
		flow: FlowName,
		method: str(),
		thing: union([ThingId, nul()]),
		message: MessageSchema,
		notices: arr(Notice),
	}),
]);

/** A person's sign-in (see `Attempt`). */
export type Attempt = Static<typeof Attempt>;
