// The providers plugin's contract (`@earendil-works/pi-roam/v1/providers`, target §7, §14): the model provider interface.
// A finished sign-in's credential stays on the server; only its attempt id reaches a make.

import {
	arr,
	type Brand,
	bool,
	EpochMs,
	editor,
	evolveInterface,
	type IdOf,
	int,
	listOf,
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
	union,
	unknown,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { messages } from "./messages.ts";
import { providersPlugin } from "./plugin.ts";

export { BUILT_IN_PROVIDERS, providerTypeOf } from "./kinds.ts";
// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** A model's id within its model provider (pi-ai's `Model.id`): made where pi-ai's models become a provider's. */
export type ModelId = Brand<string, "pi.providers.model">;
export const ModelId = str<ModelId>();

/** A pi-ai provider's id (`anthropic`): what a built-in kind signs in, refreshes and lists models with. */
export type ProviderTypeId = Brand<string, "pi.providers.providerType">;
export const ProviderTypeId = str<ProviderTypeId>();

/**
 * The APIs a compatible endpoint speaks (`pi.providers.compatible`), and a built-in kind's custom model may use beside
 * its provider's own: pi-ai's request code of each, loaded at the first request.
 */
export const COMPATIBLE_APIS = [
	"openai-completions",
	"openai-responses",
	"anthropic-messages",
	"google-generative-ai",
	"mistral-conversations",
] as const;

/** An API a compatible endpoint speaks (see `COMPATIBLE_APIS`). */
export const CompatibleApi = oneOf(...COMPATIBLE_APIS);

/** An API a compatible endpoint speaks (see `COMPATIBLE_APIS`). */
export type CompatibleApi = Static<typeof CompatibleApi>;

/** The provider type of a compatible endpoint's rows: no pi-ai provider has this id (a test pins it). */
export const COMPATIBLE_TYPE = "compatible" as ProviderTypeId;

/** A compatible endpoint's provider name, as everyone let in sees it: a stable label, never its address. */
export const COMPATIBLE_NAME = "Compatible endpoint";

/** A provider with no configuration's revision: its setup is the default one. */
export const NO_CONFIG = "" as ConfigRevision;

/** A configuration's revision: a uuidv7 per write (or per change of a file's entry), what an edit binds to. */
export type ConfigRevision = Brand<string, "pi.providers.config-revision">;
export const ConfigRevision = str<ConfigRevision>({ max: 64 });

/** A request header's name, as a provider's configuration sets it. */
export const HeaderName = str({ min: 1, max: 200 });

/** A partial connection change: each field given is set, `null` clears it, one left out stays. */
export const ConnectionPatch = obj({
	baseUrl: opt(union([str({ min: 1, max: 2000 }), nul()])),
	api: opt(union([str({ min: 1, max: 100 }), nul()])),
	compat: opt(union([map(unknown()), nul()])),
	authHeader: opt(union([bool(), nul()])),
});

/** A partial connection change (see `ConnectionPatch`). */
export type ConnectionPatch = Static<typeof ConnectionPatch>;

/**
 * What went wrong when a request resolved a provider's key or one of its headers: in the key or a header (`header` its
 * name), a variable missing (`variables` the names), a command that failed, or the login shell's variables not followed
 * now (`stopped`). Never a value or a command's text.
 */
export const KeyProblem = obj({
	in: oneOf("key", "header"),
	header: opt(HeaderName),
	kind: oneOf("missing", "failed", "stopped"),
	variables: arr(str()),
});

/** What went wrong when a request resolved a provider's key or one of its headers (see `KeyProblem`). */
export type KeyProblem = Static<typeof KeyProblem>;

/**
 * What went wrong when the last request resolved a provider's key or one of its headers (`KeyProblem`; in memory, never
 * stored; `null`: nothing).
 */
export const RequestProblem = union([nul(), KeyProblem]);

/** What went wrong when the last request resolved a provider's key or headers (see `RequestProblem`). */
export type RequestProblem = Static<typeof RequestProblem>;

/** How a model provider signs in: an API key (perhaps with provider settings) or OAuth. */
export const SignInMethod = oneOf("api_key", "oauth");

/** How a model provider signs in (see `SignInMethod`). */
export type SignInMethod = Static<typeof SignInMethod>;

/**
 * Version 7's sources: stored, or a key the login import followed from a variable, and whether the server followed it
 * then. Kept for its history (versions 2 to 7 of the built-in kinds).
 */
const LoginSourceInfoV7 = union([
	obj({ kind: lit("stored") }),
	obj({ kind: lit("env"), variable: str({ min: 1 }), followed: bool() }),
]);

/**
 * Version 3's sources: also the Pi's own Radius sign-in (the Radius plugin's provider over it). Kept for its history.
 */
const LoginSourceInfoV3 = union([LoginSourceInfoV7, obj({ kind: lit("radius") })]);

/**
 * Version 8's sources (the built-in kinds', and the compatible kind's version 1): also a variable of the login shell
 * the login import copied (`env`). Kept for their history.
 */
const LoginSourceInfoV8 = union([
	obj({ kind: lit("stored") }),
	obj({ kind: lit("env"), variable: str({ min: 1 }), followed: bool() }),
	obj({ kind: lit("config-value"), where: oneOf("file", "app"), variables: arr(str()), command: bool() }),
	obj({ kind: lit("none") }),
]);

/** Version 8's sources (see `LoginSourceInfoV8`). */
export type LoginSourceInfoV8 = Static<typeof LoginSourceInfoV8>;

/**
 * Where a model provider's key comes from, as everyone let in on it sees it, never a value or a command's text: stored
 * (a sign-in in Secrets), an owner's key value (`config-value`, `where` `app`; a file's, `file`: the variables it reads
 * and whether it runs a command), or none (it needs a sign-in).
 */
export const LoginSourceInfo = union([
	obj({ kind: lit("stored") }),
	obj({ kind: lit("config-value"), where: oneOf("file", "app"), variables: arr(str()), command: bool() }),
	obj({ kind: lit("none") }),
]);

/** Where a model provider's key comes from, as everyone let in on it sees it (see `LoginSourceInfo`). */
export type LoginSourceInfo = Static<typeof LoginSourceInfo>;

/** Version 7's sources (see `LoginSourceInfoV7`). */
export type LoginSourceInfoV7 = Static<typeof LoginSourceInfoV7>;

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
 * Whether a model provider's models can be listed now: `listed` (its `models` list says which), or `failed` with why
 * (its provider's module won't load, say: `message` in the reader's words, `details` the error's own text), its
 * `models` list empty while so. A failure is told as data, never as a list that doesn't answer: a session's list
 * doesn't wait for such a provider.
 */
export const ModelCatalog = union([
	obj({ kind: lit("listed") }),
	obj({ kind: lit("failed"), message: MessageSchema, details: str() }),
]);

/** Whether a model provider's models can be listed now (see `ModelCatalog`). */
export type ModelCatalog = Static<typeof ModelCatalog>;

/**
 * What everyone let in on a model provider sees of its login: its pi-ai provider (`providerType` its id,
 * `providerName` its name, "Anthropic"), how it signed in, whether its credential needs sign-in again (`signInAgain`),
 * and whether its models can be listed now (`catalog`). Its account's models are a list of their own
 * (`ModelProviderV2`'s `models`).
 */
export const ModelProviderInfo = obj({
	providerType: ProviderTypeId,
	providerName: str(),
	method: SignInMethod,
	status: oneOf("signedIn", "signInAgain"),
	catalog: ModelCatalog,
});

/** What everyone let in on a model provider sees of its login (see `ModelProviderInfo`). */
export type ModelProviderInfo = Static<typeof ModelProviderInfo>;

/** One model request's auth (pi-ai's `AuthResult`): its key, headers and address, the provider's settings, a label. */
export const RequestAuth = obj({
	auth: obj({ apiKey: opt(str()), headers: opt(map(union([str(), nul()]))), baseUrl: opt(str()) }),
	env: opt(map(str())),
	source: opt(str()),
});

/** One model request's auth (see `RequestAuth`). */
export type RequestAuth = Static<typeof RequestAuth>;

/** Version 1's `info`: also its account's models, one value. Kept for its history. */
const ModelProviderInfoV1 = obj({
	providerType: ProviderTypeId,
	providerName: str(),
	method: SignInMethod,
	status: oneOf("signedIn", "signInAgain"),
	models: arr(ModelInfo),
});

/**
 * Version 1 of the model provider interface: `info` with its account's models in it. A kind born on it starts its
 * chain here (`implements: ModelProviderV1`) and moves on with `evolve(…, { implements: ModelProviderV2 })`.
 */
export const ModelProviderV1 = providersPlugin.interface("model-provider", {
	version: 1,
	// Plain: everyone let in sees it.
	state: { info: ModelProviderInfoV1 },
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

/**
 * A model provider (`pi.providers.model-provider`): `info` (its login) and `models` (its account's models, a list by
 * name then id, an unchanged model keeping its row) for everyone let in on it; Read, for people (Viewer), lets them in
 * (no member: a settings section shows the login that applies to them); Use, for agents (Viewer), gives `authorize`
 * (one request's auth, refreshed on the server when it expired); Manage, for people (Admin's: its maker), gives Read
 * and `signInAgain` (the caller's finished sign-in replaces the credential). Version 2 holds the models in their own
 * list, not in `info` (each change sent as the rows it changes, the status line not drawn again for a model), and
 * says whether they can be listed now (`info.catalog`):
 * a holder of a kind version implementing version 1 (an older page) sees no models until it reloads.
 */
export const ModelProviderV2 = evolveInterface(
	ModelProviderV1,
	// Plain, both: everyone let in sees them.
	(e) => e.state("info", ModelProviderInfo).addState("models", listOf(ModelInfo)),
	// Version 1's `info` carries the models and no catalog; a mapping sees only `info`, so an old holder gets none.
	{
		1: {
			state: {
				info: ({ providerType, providerName, method, status }: ModelProviderInfo) => ({
					providerType,
					providerName,
					method,
					status,
					models: [],
				}),
			},
		},
	},
);

/**
 * When a model provider's models were last refreshed from their live catalog: `none` (its models have no live catalog
 * here now: nothing to refresh; it may change, as Radius's models' while the Pi has no usable sign-in), `never` (they
 * have one, never refreshed yet), or `refreshed` at `at` (the last time the catalog's source answered).
 */
export const ModelsRefreshedAt = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("never") }),
	obj({ kind: lit("refreshed"), at: EpochMs }),
]);

/** When a model provider's models were last refreshed (see `ModelsRefreshedAt`). */
export type ModelsRefreshedAt = Static<typeof ModelsRefreshedAt>;

/**
 * The model provider interface, version 3: when its models were last refreshed from their live catalog
 * (`modelsRefreshedAt`, plain: everyone let in sees it), and `refreshModels` under Manage (refreshes them now,
 * whatever the last refresh's time; refused where they have no live catalog, and when the refresh fails). Version 2's
 * holders keep working: they get neither.
 */
export const ModelProviderV3 = evolveInterface(ModelProviderV2, (e) =>
	e
		.addState("modelsRefreshedAt", ModelsRefreshedAt)
		.addMethod("refreshModels", obj({}), nul())
		.changeTick("manage", { gives: ["read", "signInAgain", "refreshModels"] }),
);

/**
 * Which of pi-ai's prompt cache retention tiers a request asks for: `short` or `long`. How long each lasts is the
 * model's (pi-ai's `model.promptCache`, in seconds); what a request asking for it sends is pi-ai's, per API, also on a
 * model without that tier.
 */
export const PromptCacheRetention = oneOf("short", "long");

/** Which of pi-ai's prompt cache retention tiers a request asks for (see `PromptCacheRetention`). */
export type PromptCacheRetention = Static<typeof PromptCacheRetention>;

/**
 * A model provider's prompt cache settings: which retention tier its requests ask for (`retention`), and
 * whether a session's worker keeps a conversation's entry warm (`warm`: before it expires, it sends the conversation's
 * last request again with a one-token cap, while pi-ai's policy says that pays off, for at most an hour after the
 * request, half an hour once the run settled). A request that asks for no caching itself (a compaction's) keeps that.
 */
export const PromptCache = obj({ retention: PromptCacheRetention, warm: bool() });

/** A model provider's prompt cache settings (see `PromptCache`). */
export type PromptCache = Static<typeof PromptCache>;

/** A model provider's prompt cache settings until someone changes them: pi's own defaults. */
export const DEFAULT_PROMPT_CACHE: PromptCache = { retention: "short", warm: true };

/** A change of a model provider's prompt cache settings: the fields given, the others kept. */
export const PromptCacheChange = obj({ retention: opt(PromptCacheRetention), warm: opt(bool()) });

/** A change of a model provider's prompt cache settings (see `PromptCacheChange`). */
export type PromptCacheChange = Static<typeof PromptCacheChange>;

/**
 * The model provider interface, version 4: its prompt cache settings (`promptCache`, plain: everyone let in sees them,
 * the agents' requests follow them) and `setPromptCache` under Manage (changes the fields given; answers the settings
 * as committed). Version 3's holders get neither.
 */
export const ModelProviderV4 = evolveInterface(ModelProviderV3, (e) =>
	e
		.addState("promptCache", PromptCache)
		.addMethod("setPromptCache", PromptCacheChange, PromptCache)
		.changeTick("manage", { gives: ["read", "signInAgain", "refreshModels", "setPromptCache"] }),
);

/**
 * The model provider interface, version 5: `authorize` may name the model a request is for and the revision of its
 * definition (`model`, `revision`, both or neither). A kind whose definitions depend on a configuration (the providers
 * plugin's) answers only for the model and revision a request was built from (another revision: `pi.providers.stale`;
 * a configured provider asked with neither: `pi.providers.needs-model`); a kind without one ignores them. Version 4's
 * holders call it with `{}`.
 */
export const ModelProviderV5 = evolveInterface(
	ModelProviderV4,
	(e) => e.args("authorize", obj({ model: opt(ModelId), revision: opt(str({ max: 64 })) })),
	// Version 4's arguments, mapped old to current: `{}` is a valid version 5 argument as it is.
	{ 4: { methods: { authorize: { args: (old: Record<string, never>) => old } } } },
);

/** A model provider's id: a thing of any kind implementing `pi.providers.model-provider`. */
export type ProviderId = IdOf<typeof ModelProviderV5>;
export const ProviderId = str<ProviderId>();

/** One prompt cache retention tier a model offers, with how long its entries live (pi-ai's `model.promptCache`). */
export const PromptCacheTier = obj({ retention: PromptCacheRetention, seconds: int({ min: 1 }) });

/** One prompt cache retention tier a model offers (see `PromptCacheTier`). */
export type PromptCacheTier = Static<typeof PromptCacheTier>;

/**
 * The prompt cache tiers model provider `provider`'s models offer (`tiers`: each tier and lifetime once, short first,
 * then by lifetime), derived on the server from each listed model's definition (its kind's `ModelDefinitions` entry,
 * whatever the kind) and again at each change of its models or their refresh time (a refresh may change their tiers
 * alone). None while no model has tiers, while they are being read,
 * and while a definition can't be read: its Settings part then shows no prompt cache rows. Its own object, apart from
 * the model lists, so a picker's or a session list's hold never reads the definitions. For any signed-in person: what
 * `PromptCacheSettings` (`/v1/web/providers`) holds to show the rows.
 */
export const ModelProviderPromptCache = providersPlugin.remote("model-provider-prompt-cache", {
	version: 1,
	params: { provider: ProviderId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { tiers: arr(PromptCacheTier) },
});

/** Version 7's make input: a person's finished sign-in, never a secret. */
export const ModelProviderInput = obj({ attempt: AttemptId });

/** A make's input: a person's finished sign-in (none only for a provider kept from a file: the server sets that). */
const ModelProviderInputV8 = obj({ attempt: opt(AttemptId) });

/** A model's fields as Settings and the `config` tool show them (pi-ai's `Model`, the parts the model sheet draws). */
export const ModelFields = obj({
	name: str(),
	api: str(),
	reasoning: bool(),
	input: arr(str()),
	contextWindow: num(),
	maxTokens: num(),
	cost: map(unknown()),
	thinkingLevelMap: opt(map(unknown())),
	promptCache: opt(map(unknown())),
	compat: opt(map(unknown())),
});

/** A model's fields (see `ModelFields`). */
export type ModelFields = Static<typeof ModelFields>;

/**
 * One model as Settings and the `config` tool show it: its effective fields, its catalog's (`null`: a custom model,
 * which has none), and whether it is a custom model; never its headers.
 */
export const ModelView = obj({ effective: ModelFields, catalog: union([ModelFields, nul()]), custom: bool() });

/** One model as Settings shows it (see `ModelView`). */
export type ModelView = Static<typeof ModelView>;

/**
 * A configured header as configurers see it: an app's plain value with its value; an owner's value (`config-value`) or
 * a file's (`set`) without it.
 */
export const HeaderShown = union([
	obj({ name: HeaderName, kind: lit("plain"), value: str() }),
	obj({ name: HeaderName, kind: lit("config-value"), variables: arr(str()), command: bool() }),
	obj({ name: HeaderName, kind: lit("set") }),
]);

/** A configured header as configurers see it (see `HeaderShown`). */
export type HeaderShown = Static<typeof HeaderShown>;

/**
 * A model provider's configuration as Configure shows it: its connection, headers (`HeaderShown`), custom models and
 * overrides by model (an app's with their plain model headers), the problems of a stored configuration that no longer
 * fits pi's entry, and its revision (what the JSON editor, Sign in and owners' values bind to). Never its key.
 */
export const ProviderConfigView = obj({
	connection: obj({ baseUrl: opt(str()), api: opt(str()), compat: opt(map(unknown())), authHeader: opt(bool()) }),
	headers: arr(HeaderShown),
	models: arr(map(unknown())),
	modelOverrides: map(map(unknown())),
	problems: arr(obj({ at: str(), message: MessageSchema })),
	revision: ConfigRevision,
});

/** A model provider's configuration as Configure shows it (see `ProviderConfigView`). */
export type ProviderConfigView = Static<typeof ProviderConfigView>;

/** `setHeader`'s argument: a plain header (`null` removes it). */
const SetHeaderArgs = obj({ name: HeaderName, value: union([str({ max: 8000 }), nul()]) });

/** `setModel`'s argument: custom model `model` set to pi's model entry `definition` (its `id` `model`), or removed. */
const SetModelArgs = obj({ model: ModelId, definition: union([map(unknown()), nul()]) });

/** `setOverride`'s argument: model `model`'s override changed field by field (a `null` field removed). */
const SetOverrideArgs = obj({ model: ModelId, patch: map(unknown()) });

/** `replaceConfig`'s argument: pi's provider entry less its key and headers, while the configuration is at `revision`. */
const ReplaceConfigArgs = obj({ config: map(unknown()), revision: ConfigRevision });

/** `signInAt`'s argument: the caller's finished sign-in, for the route of the configuration at `revision`. */
const SignInAtArgs = obj({ attempt: AttemptId, revision: ConfigRevision });

/**
 * A configurable model provider's state, methods and ticks (the built-in kinds' version 8, the compatible kind):
 * Configure (Admin's, for all: its maker, owners, agents a person gave Admin) gives `config`, `model` and the setters;
 * Sign in (Admin's, people) gives `signInAt`.
 */
const CONFIG_STATE = { config: ProviderConfigView };

/** A configurable model provider's methods (see `CONFIG_STATE`). */
const CONFIG_METHODS = {
	/** One model's effective and default values. */
	model: method(obj({ model: ModelId }), ModelView),
	/** Changes the connection's fields given (`null` clears one); answers the configuration as committed. */
	setConnection: method(ConnectionPatch, ProviderConfigView),
	setHeader: method(SetHeaderArgs, ProviderConfigView),
	setModel: method(SetModelArgs, ProviderConfigView),
	setOverride: method(SetOverrideArgs, ProviderConfigView),
	replaceConfig: method(ReplaceConfigArgs, ProviderConfigView),
	/** The caller's finished sign-in replaces the key, for the configuration's route at `revision`. */
	signInAt: method(SignInAtArgs),
};

/** A configurable model provider's ticks (see `CONFIG_STATE`), whole: both Admin's (no `atLeast`). */
const CONFIG_TICKS = {
	configure: {
		label: messages.message("tickConfigure"),
		gives: ["config", "model", "setConnection", "setHeader", "setModel", "setOverride", "replaceConfig"],
	},
	signIn: { label: messages.message("tickSignIn"), gives: ["signInAt"], for: "people" },
} as const;

/** Whom the configurable ticks are for, as a kind's step takes it (`KindData.for`). */
const CONFIG_FOR = { signIn: "people" } as const;

/** Version 3's input: a person's finished sign-in, or a link to the Pi's Radius sign-in. Kept for its history. */
const ModelProviderInputV3 = obj({ attempt: opt(AttemptId), source: opt(lit("radius")) });

/**
 * The kind of pi-ai's built-in provider `providerType`, `<plugin>.<id>`: a model provider people make by signing in.
 * Version 2 adds `source` (where its credential comes from, `LoginSourceInfo`), plain: everyone let in sees it, as
 * `info`. Version 3 adds the Radius plugin's link (a source and a make input); version 4 drops it (the Radius
 * plugin's models are its own kind's; version 3's holders are refused, an older page reloads); version 5
 * implements `ModelProviderV2` (its models a list of their own: a holder of an older version sees none until it
 * reloads); version 6 implements `ModelProviderV3` (`modelsRefreshedAt`, `refreshModels`); version 7 implements
 * `ModelProviderV4` (`promptCache`, `setPromptCache`); version 8 implements `ModelProviderV5` (a request bound to its
 * model's definition) and is configurable (`CONFIG_STATE`: Configure and Sign in, the key's source with owners' key
 * values and none, the last request's `problem`), its make's sign-in optional for a provider kept from a file; version
 * 9 drops the login import's `env` source (no login follows a variable).
 */
export function builtInModelProvider(providerType: string) {
	return providersPlugin
		.thing(providerType, {
			implements: ModelProviderV1,
			version: 1,
			// A person signs in; an agent asks.
			make: { atLeast: editor, for: "people" },
			// The interface's ticks only until version 8 adds Configure and Sign in.
			ticks: {},
			input: ModelProviderInput,
		})
		.evolve((e) => e.addState("source", LoginSourceInfoV7))
		.evolve((e) => e.state("source", LoginSourceInfoV3), { input: ModelProviderInputV3 })
		.evolve((e) => e.state("source", LoginSourceInfoV7), { input: ModelProviderInput })
		.evolve((e) => e, { implements: ModelProviderV2 })
		.evolve((e) => e, { implements: ModelProviderV3 })
		.evolve((e) => e, { implements: ModelProviderV4 })
		.evolve(
			(e) =>
				e
					.state("source", LoginSourceInfoV8)
					.addState("problem", RequestProblem)
					.addState("config", CONFIG_STATE.config)
					.addMethod("model", obj({ model: ModelId }), ModelView)
					.addMethod("setConnection", ConnectionPatch, ProviderConfigView)
					.addMethod("setHeader", SetHeaderArgs, ProviderConfigView)
					.addMethod("setModel", SetModelArgs, ProviderConfigView)
					.addMethod("setOverride", SetOverrideArgs, ProviderConfigView)
					.addMethod("replaceConfig", ReplaceConfigArgs, ProviderConfigView)
					.addMethod("signInAt", SignInAtArgs, nul())
					.addTick("configure", CONFIG_TICKS.configure)
					.addTick("signIn", { label: CONFIG_TICKS.signIn.label, gives: CONFIG_TICKS.signIn.gives }),
			{ implements: ModelProviderV5, input: ModelProviderInputV8, for: CONFIG_FOR },
		)
		.evolve((e) => e.state("source", LoginSourceInfo));
}

/** A built-in model provider kind (`builtInModelProvider`'s). */
export type BuiltInModelProvider = ReturnType<typeof builtInModelProvider>;

/**
 * One kind per pi-ai built-in provider, in `BUILT_IN_PROVIDERS`' order (pinned to pi-ai by a test), made at the first
 * call: every plugin importing this contract has its own copy of it, and 44 histories of 9 versions are not made in
 * a copy that never asks for them (a worker's start pays each copy).
 */
export function builtInModelProviders(): readonly BuiltInModelProvider[] {
	allBuiltInKinds ??= BUILT_IN_PROVIDERS.map(({ providerType }) => builtInKindOf(providerType)!);
	return allBuiltInKinds;
}

let allBuiltInKinds: readonly BuiltInModelProvider[] | undefined;

/**
 * A compatible endpoint (`pi.providers.compatible`): a model provider for any server speaking one of
 * `COMPATIBLE_APIS` at an address (a local Ollama or vLLM, a company gateway), its models the configuration's own
 * (no catalog), its key a typed one in Secrets or an owner's key value (a local server takes any key). Configurable as
 * the built-in kinds are (`CONFIG_STATE`); who sees its address: Configure only. A person makes one with its
 * connection (`api`, `baseUrl`, an http(s) address checked on the server) and a finished sign-in of its own flow (one
 * method, a typed key); one kept from models.json passes neither. Version 2 drops the login import's
 * `env` source, as the built-in kinds' version 9.
 */
export const CompatibleKind = providersPlugin
	.thing("compatible", {
		implements: ModelProviderV5,
		version: 1,
		make: { atLeast: editor, for: "people" },
		state: { source: LoginSourceInfoV8, problem: RequestProblem, ...CONFIG_STATE },
		methods: CONFIG_METHODS,
		ticks: CONFIG_TICKS,
		input: obj({
			connection: opt(obj({ api: CompatibleApi, baseUrl: str({ min: 1, max: 2000 }) })),
			attempt: opt(AttemptId),
		}),
	})
	.evolve((e) => e.state("source", LoginSourceInfo));

/**
 * The model provider kind of pi-ai's built-in provider `providerType` (its entry of `builtInModelProviders()`, named
 * `<plugin>.<providerType>`), made at its first ask; `undefined` for an id pi-ai has no built-in provider of.
 */
export function builtInKindOf(providerType: string): BuiltInModelProvider | undefined {
	const made = builtInKinds.get(providerType);
	if (made !== undefined) return made;
	if (!BUILT_IN_PROVIDERS.some((provider) => provider.providerType === providerType)) return undefined;
	const Kind = builtInModelProvider(providerType);
	builtInKinds.set(providerType, Kind);
	return Kind;
}

/** The built-in kinds made so far, by provider type: one kind object per provider type in this copy. */
const builtInKinds = new Map<string, BuiltInModelProvider>();

/**
 * One model provider's models as a picker lists them: the model provider (its thing's id), its name as people know it
 * there (`name`: the thing's, "Personal Radius", else its provider's when the thing has none; what tells two logins
 * of one provider apart), its pi-ai provider's name (`providerName`: "Radius") and its account's models.
 */
export const ProviderRows = obj({ provider: ProviderId, name: str(), providerName: str(), models: arr(ModelInfo) });

/** One model provider's models as a picker lists them (see `ProviderRows`). */
export type ProviderRows = Static<typeof ProviderRows>;

/** The types of models beside chat models a provider may offer: image generation and structured classifiers. */
export const TypedModelType = oneOf("image", "classifier");

/** A type of models beside chat models (see `TypedModelType`). */
export type TypedModelType = Static<typeof TypedModelType>;

/**
 * One image or classifier model as a model provider offers it: its type, id and name, and what it takes and gives
 * (`input`: pi-ai's input modalities, `text` and `image`; `output`, an image model's: `image`, perhaps `text`).
 */
export const TypedModelInfo = obj({
	type: TypedModelType,
	model: ModelId,
	name: str(),
	input: arr(str()),
	output: opt(arr(str())),
});

/** One image or classifier model as a model provider offers it (see `TypedModelInfo`). */
export type TypedModelInfo = Static<typeof TypedModelInfo>;

/**
 * One model provider's image or classifier models, as `SessionModels.typed` answers them: the model provider, its
 * names (as `ProviderRows` has them) and the models.
 */
export const TypedProviderRows = obj({
	provider: ProviderId,
	name: str(),
	providerName: str(),
	models: arr(TypedModelInfo),
});

/** One model provider's image or classifier models (see `TypedProviderRows`). */
export type TypedProviderRows = Static<typeof TypedProviderRows>;

/**
 * A listed model provider as `SessionModels` lists it: the provider (its thing's id), its name as its row has it
 * (`ProviderRows`' `name`), and its place in the list (`at`, nearest last).
 */
export const ListedProvider = obj({ provider: ProviderId, name: str(), at: int() });

/** A listed model provider (see `ListedProvider`). */
export type ListedProvider = Static<typeof ListedProvider>;

/**
 * The model providers some agents in workspace `workspace` may Use, nearest last: `agents` says which, `own` the
 * session `workspace`'s own agents (`agent:S`, for everyone the session's agent thing lets in, `SessionAccess`), `new`
 * a new session's agents there (`NEW_AGENTS`, for everyone present there); the caller knows which (a session's
 * composer and worker `own`, a start screen or a make form `new`), and `own` of a workspace that is no session lists
 * none (no such agents). `complete` once the agents' answers are in and every listed provider has its rows; while not,
 * only providers listed before stay listed (a provider is never listed before its models; what takes away applies at
 * once). The server and a session's own worker of its `own` list (`worker`) also get one model's definition (pi-ai's
 * `Model`) as its provider's account has it now, the merged rows filtered by a search, and the listed providers' image
 * and classifier models (`typed`, never in the rows: pickers and the chat list show chat models only).
 */
export const SessionModels = providersPlugin.remote("session-models", {
	// Keyed by a workspace and which agents there, `NewSessionModels` merged in; the providers with their names one
	// list (`listed`). 5: `typed`.
	version: 5,
	params: { workspace: WorkspaceId, agents: oneOf("own", "new") },
	hostAddress: () => Server(),
	admission: obj({}),
	/**
	 * `providers`: the listed providers' ids, for the server and the worker; `listed`: each with its name and place, for
	 * a page's picker (an unchanged provider's row kept).
	 */
	state: { complete: bool(), providers: arr(ProviderId), listed: listOf(ListedProvider) },
	methods: {
		/**
		 * Model `model` of model provider `provider` as pi-ai's definition (a chat model its rows offer, or an image or
		 * classifier model its kind's `typed` offers); refused for one not listed or not offered.
		 */
		definition: method(obj({ provider: ProviderId, model: ModelId }), unknown()),
		/**
		 * The listed providers' rows, merged in their order, filtered by provider and model name (each word a prefix).
		 */
		list: method(obj({ query: opt(str({ max: 200 })) }), arr(ProviderRows)),
		/**
		 * The listed providers' models of type `type`, in their order, filtered as `list` filters (a provider with none left
		 * out). Read from each provider's kind (`ModelDefinitions`' `typed`) at the call.
		 */
		typed: method(obj({ type: TypedModelType, query: opt(str({ max: 200 })) }), arr(TypedProviderRows)),
	},
	ticks: { worker: { gives: ["definition", "list", "typed"] } },
});
