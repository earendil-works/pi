// The providers plugin's contract: the model provider interface, its built-in kinds and model lists.
// Data only: every facet imports it. A make or sign-in again takes an Auth attempt id, never a credential.

import {
	AttemptId,
	arr,
	type Brand,
	bool,
	editor,
	type IdOf,
	map,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
	unknown,
	viewer,
	WorkspaceId,
	whileFollowed,
} from "@earendil-works/p4/v1";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { messages } from "./messages.ts";
import { providersPlugin } from "./plugin.ts";

/** A model's id within its model provider (pi-ai's `Model.id`): made where pi-ai's models become a provider's. */
export type ModelId = Brand<string, "pi.providers.model">;
export const ModelId = str<ModelId>();

/** A pi-ai provider's id (`anthropic`): what a built-in kind signs in, refreshes and lists models with. */
export type ProviderTypeId = Brand<string, "pi.providers.providerType">;
export const ProviderTypeId = str<ProviderTypeId>();

/** How a model provider signs in: an API key (perhaps with provider settings) or OAuth. */
export const SignInMethod = oneOf("api_key", "oauth");

/** How a model provider signs in (see `SignInMethod`). */
export type SignInMethod = Static<typeof SignInMethod>;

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
 */
function builtInModelProvider(providerType: string) {
	return providersPlugin.thing(providerType, {
		implements: ModelProviderV1,
		version: 1,
		// A person signs in; an agent asks.
		make: { atLeast: editor, for: "people" },
		// The interface's ticks only (target §7: a built-in kind adds none now).
		ticks: {},
		input: ModelProviderInput,
	});
}

/** One kind per pi-ai built-in provider, in `BUILT_IN_PROVIDERS`' order (pinned to pi-ai by a test). */
export const BUILT_IN_MODEL_PROVIDERS = BUILT_IN_PROVIDERS.map(({ providerType }) =>
	builtInModelProvider(providerType),
);

/** A built-in model provider kind (see `BUILT_IN_MODEL_PROVIDERS`). */
export type BuiltInModelProvider = (typeof BUILT_IN_MODEL_PROVIDERS)[number];

/**
 * One model provider's models as a picker lists them: the model provider (its thing's id), its provider's name
 * ("Anthropic", never the thing's) and its account's models.
 */
export const ProviderRows = obj({ provider: ProviderId, providerName: str(), models: arr(ModelInfo) });

/** One model provider's models as a picker lists them (see `ProviderRows`). */
export type ProviderRows = Static<typeof ProviderRows>;

/**
 * One model provider's models (`provider`: its thing's id), one object for every session and page that holds it: its
 * provider's name and, computed and sent only while watched, its account's models, as its `info` gives them. For the
 * server, sessions' workers and any signed-in person: nothing in it is secret or names a workspace or a thing.
 */
export const ModelProviderModels = providersPlugin.remote("model-provider-models", {
	version: 1,
	params: { provider: ProviderId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { providerName: str(), models: whileFollowed(arr(ModelInfo)) },
});

/**
 * The model providers session `session`'s agent may Use, nearest last, for everyone the session's agent thing lets in
 * (`SessionAccess`). `complete` once the agent's answers are in and every listed provider has its rows; while not, only
 * providers listed before stay listed (a provider is never listed before its models; what takes away applies at
 * once). The session's own worker and the server (`worker`) also get one model's definition (pi-ai's `Model`) as its
 * provider's account has it now, and the merged rows filtered by a search.
 */
export const SessionModels = providersPlugin.remote("session-models", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { complete: bool(), providers: arr(ProviderId) },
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

/**
 * The code of `SessionModels.definition`'s refusal of a model its provider doesn't offer (or a provider not listed):
 * the worker records it as refused, and tries any other failure again.
 */
export const NOT_OFFERED = providersPlugin.id("not-offered");

/**
 * The model providers a new session's agents in `workspace` would get (the Agents party's Use there), nearest last,
 * for everyone present in `workspace`; `complete` as in `SessionModels`.
 */
export const NewSessionModels = providersPlugin.remote("new-session-models", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { complete: bool(), providers: arr(ProviderId) },
});
