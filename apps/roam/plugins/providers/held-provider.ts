// A held model provider's provider on a session's worker (`heldProvider`).
// Registered under the model provider thing's id, so two model providers of one pi-ai provider are two providers and a
// `ModelChoice` `{ provider, model }` is Durable's `ModelRef { provider, modelId }` by name. Each request takes the auth
// the thing's `authorize` gives at that request, as the agent: Use taken back refuses the next request, and the value
// lives in memory for that request only. A model no longer held is refused, never sent.
//
// Another plugin's kind's request (Radius's models, the test kind) keeps its address (the auth's per-credential
// endpoint pi-ai laid over it) and takes its auth through `Models` (`apiKey.resolve`: `authorize({})`). A request of
// this plugin's kinds is bound to its definition (`ModelProvider`): `resolve` only lets every request with Use
// through, `check` says whether the provider is usable from its plain status, and at dispatch the request authorizes
// with its model and the revision of the definition it holds. Refused `stale` (the configuration changed meanwhile), it
// takes the newer definition once it is here (waiting for it within the request's one budget) and tries once more. It
// goes out with that definition (its catalog headers kept off the model, so the request code spreads none of them),
// the auth's address over the definition's, and the headers merged once: the definition's catalog headers, then the
// auth's, then the request's own, names compared case-insensitively. A custom model on an API its pi-ai provider
// doesn't stream goes through pi-ai's request code of that API. Its key and header values never reach an error the
// conversation keeps: a value with a control character is refused before any request code sees it, and every value is
// taken out of an error's message (a transport or a server may echo one).
// A request asks for the thing's prompt cache retention unless it asked for its own (a compaction's none), so the
// setting rules and pi-ai's `PI_CACHE_RETENTION` fallback never applies in a session; each request is told to `sent`
// for cache warming, a bound one with where it went.
// A request goes out at a level its model has: pi-ai's `clampThinkingLevel` at dispatch, on the definition it is sent
// with (not all of pi-ai's request code clamps), no level counting as off. A cache refresh comes through here too: its
// saved level is clamped again, against the definition of then. The level saved is never changed.
//
// Image generation and classification (`generateImages`, `classify`) take the same way for a model of those types the
// session fetched for a call (`ProviderSource.definition` has it then): refused for one not fetched, bound as a chat
// request is for this plugin's kinds, their error text cleaned of the key and header values the same way. They are
// listed beside the chat models (`getAllModels`), never in `getModels`: the harness's chat lists stay chat only.

import {
	type Api,
	BACKGROUND_CONTEXT,
	type KindName,
	type Model,
	PluginError,
	type Provider,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
	type AnyModel,
	type AssistantMessageEvent,
	type AssistantMessageEventStream,
	type ClassifierApi,
	type ClassifierModel,
	clampThinkingLevel,
	type ImageApi,
	type ImageModel,
	isModelType,
	lazyStream,
	mergeHeaders,
	type ProviderStreams,
	type StreamOptions,
} from "@earendil-works/pi-roam/v1/worker";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";
import type { BoundAt, RequestBinding, SentRequest } from "./cache-warming.ts";
import type { ModelId, ModelProvider, ProviderId, RequestAuth } from "./contract.ts";
import { accountTypeOf, NOT_OFFERED, REQUEST_BUDGET_MS } from "./own.ts";
import { providersPlugin } from "./plugin.ts";
import { apisOf } from "./provider-apis.ts";

/**
 * A model's definition as the worker holds it (a chat model, or an image or classifier one fetched for a call): of this
 * plugin's kinds (`bound`) pi-ai's model without headers, the revision a request of it is authorized for and its
 * catalog headers; of another plugin's kind (`plain`) its model, whose requests aren't bound.
 */
export type Defined =
	| {
			readonly kind: "bound";
			readonly model: AnyModel;
			readonly revision: string;
			readonly headers: Readonly<Record<string, string>> | undefined;
	  }
	| { readonly kind: "plain"; readonly model: AnyModel };

/** A definition of this plugin's kinds (see `Defined`). */
type BoundDefined = Extract<Defined, { readonly kind: "bound" }>;

/** What a held provider reads of the session: its definitions now, and its kind's request code (loaded once). */
export type ProviderSource = {
	/** Model provider `provider`'s chat models as fetched, under its id (the same array while they are unchanged). */
	readonly models: (provider: ProviderId) => readonly Model<Api>[];
	/** Model provider `provider`'s chat models and the image and classifier models fetched for calls, under its id. */
	readonly allModels: (provider: ProviderId) => readonly AnyModel[];
	/** Model `model` of model provider `provider` as defined now (`undefined`: not held, not offered). */
	readonly definition: (provider: ProviderId, model: string) => Defined | undefined;
	/**
	 * Settles once model `model` of `provider` is no longer defined at `revision` (another definition, none, the hold
	 * gone); rejects when `signal` ends first.
	 */
	readonly redefined: (provider: ProviderId, model: string, revision: string, signal: AbortSignal) => Promise<void>;
	/** The request code of kind `kind`: pi-ai's provider, loaded at its first use. */
	readonly code: (kind: KindName) => Promise<Provider>;
	/** pi-ai's request code of API `api`, for a model on an API its provider doesn't stream (made once). */
	readonly streams: (api: Api) => ProviderStreams;
	/** Told each request `streamSimple` sends, with its stream. */
	readonly sent: (stream: AssistantMessageEventStream, request: SentRequest) => void;
	/**
	 * Whether a request with `signal`, of `model` as the provider defines it now (bound to `bound`, for a bound one), may
	 * still be dispatched: asked after its auth, right before the request code sends it (a prompt cache refresh no
	 * longer wanted may not).
	 */
	readonly dispatchable: (signal: AbortSignal | undefined, model: Model<Api>, bound: BoundAt | undefined) => boolean;
};

/** The source's two calls about a request's warming (`ProviderSource`'s `sent` and `dispatchable`). */
export type RequestWarming = Pick<ProviderSource, "sent" | "dispatchable">;

/** The request code a request runs through: its model and options as sent. */
type Run = (
	code: ProviderStreams,
	model: Model<Api>,
	options: StreamOptions | undefined,
) => AssistantMessageEventStream;

/** Model provider `held`'s provider: see the file's head. */
export function heldProvider(held: InterfaceHeld<typeof ModelProvider>, source: ProviderSource): Provider {
	const { thing, kind, ref } = held;
	const name = ref.info.value.providerName;
	const bound = accountTypeOf(kind) !== undefined;
	/** The defined model `model` (refused when it is held no more). */
	const definedNow = (model: string) => {
		const now = source.definition(thing, model);
		if (now === undefined) throw new PluginError(NOT_OFFERED, `providers: ${thing} offers no model ${model}`);
		return now;
	};
	/** The defined model `model` of this plugin's kind, with its revision (a plain one is refused: not bound here). */
	const boundNow = (model: string): BoundDefined => {
		const now = definedNow(model);
		if (now.kind !== "bound") throw new PluginError(NOT_OFFERED, `providers: ${thing}'s ${model} is not bound`);
		return now;
	};
	/** `model`, a defined model, as a chat model (refused when it is of another type). */
	const chatOf = (model: AnyModel): Model<Api> => {
		if (!isModelType(model, "chat"))
			throw new PluginError(NOT_OFFERED, `providers: ${model.id} of ${thing} is no chat model`);
		return model;
	};
	/**
	 * The auth of a request of `model`, bound to its definition's revision: on `stale`, once more with the newer
	 * definition (waited for while the held one is still the same), all within the request's budget.
	 */
	const bind = async (model: ModelId, signal: AbortSignal | undefined) => {
		const budget = AbortSignal.any([
			AbortSignal.timeout(REQUEST_BUDGET_MS),
			...(signal === undefined ? [] : [signal]),
		]);
		const context = withAbortSignal(budget, BACKGROUND_CONTEXT);
		const authorize = ref.authorize;
		if (authorize === undefined) throw new PluginError(NOT_OFFERED, `providers: ${thing} is not given with Use`);
		const ask = async (now: BoundDefined) => ({
			defined: now,
			auth: await authorize({ model, revision: now.revision }, context),
		});
		const defined = boundNow(model);
		try {
			return await ask(defined);
		} catch (error) {
			if (!(error instanceof PluginError) || error.code !== STALE) throw error;
			if (boundNow(model).revision === defined.revision) {
				await source.redefined(thing, model, defined.revision, budget);
			}
			return await ask(boundNow(model));
		}
	};
	/**
	 * A request of `model` made by the request code once it is loaded: the model as the provider holds it now, under
	 * pi-ai's provider id (request code checks it: `anthropic`, `github-copilot`); refused when it holds it no more.
	 */
	const later = (
		model: Model<Api>,
		options: StreamOptions | undefined,
		binding: RequestBinding | undefined,
		run: Run,
	) =>
		lazyStream(
			model,
			async () => {
				const provider = await source.code(kind);
				if (binding === undefined) {
					const now = chatOf(definedNow(model.id).model);
					// The last step before the request code sends it, after its auth, with the model as defined now: a refresh
					// no longer wanted by then is not sent.
					if (!source.dispatchable(options?.signal, now, undefined))
						throw new Error("providers: a prompt cache refresh no longer wanted is not sent");
					// The request's own address kept: pi-ai lays the auth's per-credential endpoint over it (Copilot's).
					return run(provider, { ...now, baseUrl: model.baseUrl, provider: provider.id }, options);
				}
				// pi-ai's model id, of a model of this provider's.
				const { defined, auth } = await bind(model.id as ModelId, options?.signal);
				const chat = chatOf(defined.model);
				const at: BoundAt = { revision: defined.revision, destination: auth.auth.baseUrl ?? chat.baseUrl };
				if (!source.dispatchable(options?.signal, chat, at))
					throw new Error("providers: a prompt cache refresh no longer wanted is not sent");
				binding.at = at;
				const code = apisOf(provider).has(chat.api) ? provider : source.streams(chat.api);
				const sent = { ...chat, baseUrl: at.destination, provider: provider.id };
				const authed = withAuth(options, defined, auth);
				const secrets = secretsOf(authed);
				return withoutSecrets(run(code, sent, authed), secrets);
			},
			undefined,
			options?.signal,
		);
	/**
	 * A call of an image or classifier model `model` (of type `type`) through the request code once it is loaded: for a
	 * bound kind with the auth bound to its definition (its address over the definition's), else as asked (`Models`
	 * applied the auth); refused when the model isn't fetched for a call, or is of another type. Its error text is
	 * cleaned of the key and header values it was sent with.
	 */
	const typedCall = async <M extends ImageModel<ImageApi> | ClassifierModel<ClassifierApi>, O extends AuthOptions, R>(
		type: M["type"],
		model: M,
		options: O | undefined,
		run: (code: Provider, sent: M, options: O | undefined) => Promise<R & { errorMessage?: string }>,
	): Promise<R & { errorMessage?: string }> => {
		const now = definedNow(model.id).model;
		if (now.type !== type)
			throw new PluginError(NOT_OFFERED, `providers: ${model.id} of ${thing} is no ${type} model`);
		const provider = await source.code(kind);
		if (!bound) return run(provider, { ...model, provider: provider.id }, options);
		// pi-ai's model id, of a model of this provider's.
		const { defined, auth } = await bind(model.id as ModelId, options?.signal);
		// Checked above: the definition is of the call's type (a revision of one model keeps its type).
		const sent = {
			...(defined.model as M),
			baseUrl: auth.auth.baseUrl ?? defined.model.baseUrl,
			provider: provider.id,
		};
		const authed = withAuth(options, defined, auth);
		const secrets = secretsOf(authed);
		const result = await run(provider, sent, authed);
		return result.errorMessage === undefined
			? result
			: { ...result, errorMessage: redacted(result.errorMessage, secrets) };
	};
	/** `options` with the thing's prompt cache retention, unless they ask for their own. */
	const retained = <O extends StreamOptions>(options: O | undefined): O =>
		// A spread of `O` widens to its fields; every field of a stream's options is optional, `cacheRetention` one.
		({ ...options, cacheRetention: options?.cacheRetention ?? ref.promptCache.value.retention }) as O;
	return {
		id: thing,
		name,
		auth: {
			apiKey: {
				name,
				// A bound kind's availability is its plain status: no call, no command.
				...(bound
					? {
							check: async () =>
								ref.info.value.status === "signedIn" ? { type: "api_key" as const } : undefined,
						}
					: {}),
				resolve: async () => {
					const authorize = ref.authorize;
					if (authorize === undefined) return undefined;
					// A bound kind's request authorizes at dispatch, for its model's definition: any request with Use gets that far.
					if (bound) return { auth: {} };
					// On the agent's held reference; the request's own cancellation is pi-ai's.
					return authorize({}, BACKGROUND_CONTEXT);
				},
			},
		},
		getModels: () => source.models(thing),
		getAllModels: () => source.allModels(thing),
		generateImages: (model, context, options) =>
			typedCall("image", model, options, async (code, sent, sentOptions) => {
				if (code.generateImages === undefined) throw new Error(`providers: ${name} generates no images`);
				return code.generateImages(sent, context, sentOptions);
			}),
		classify: (model, context, options) =>
			typedCall("classifier", model, options, async (code, sent, sentOptions) => {
				if (code.classify === undefined) throw new Error(`providers: ${name} classifies nothing`);
				return code.classify(sent, context, sentOptions);
			}),
		stream: (model, context, options) =>
			later(model, options, bound ? {} : undefined, (code, sent, sentOptions) =>
				code.stream(sent, context, retained(sentOptions)),
			),
		streamSimple: (model, context, options) => {
			const asked = retained(options);
			const binding: RequestBinding | undefined = bound ? {} : undefined;
			const stream = later(model, asked, binding, (code, sent, sentOptions) => {
				const level = clampThinkingLevel(sent, asked.reasoning ?? "off");
				return code.streamSimple(sent, context, { ...sentOptions, reasoning: level === "off" ? undefined : level });
			});
			source.sent(stream, { provider: thing, model, messages: context.messages, options: asked, binding });
			return stream;
		},
	};
}

/**
 * The key and header values a bound request carries (`options`, its auth laid over), checked sendable first: a value
 * with a control character (a line break a key command printed) is refused with a fixed text before any request code
 * sees it, since a transport's own error would quote it. Each value is taken out of an error's text as given and as
 * HTTP sends it (trimmed); a value too short to take out safely withholds the error's text whole (`unsafe`).
 */
function secretsOf(options: AuthOptions): Secrets {
	const given = [
		...(options.apiKey === undefined ? [] : [options.apiKey]),
		...Object.values(options.headers ?? {}).filter((value): value is string => typeof value === "string"),
	];
	for (const value of given) {
		if (UNSENDABLE.test(value)) throw new Error(UNSENDABLE_TEXT);
	}
	const values = new Set<string>();
	let unsafe = false;
	for (const value of given) {
		for (const form of [value, value.trim()]) {
			// Too short to cut out of a text without cutting ordinary words: the text isn't forwarded at all.
			if (form.length < SECRET_MIN) unsafe = true;
			else values.add(form);
		}
	}
	return { values: [...values].sort((a, b) => b.length - a.length), unsafe };
}

/** A bound request's secrets as its errors are cleaned of them (see `secretsOf`). */
type Secrets = { readonly values: readonly string[]; readonly unsafe: boolean };

/** A character no header can carry: a control character other than a tab, or one outside Latin-1. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it finds.
const UNSENDABLE = /[\u0000-\u0008\u000a-\u001f\u007f]|[^\u0000-\u00ff]/;

/** Why a request wasn't sent, value-free. */
const UNSENDABLE_TEXT = "A configured key or header holds a character a request can't carry: nothing was sent.";

/** The shortest value taken out of an error text. */
const SECRET_MIN = 4;

/**
 * Request code's events with every value of `secrets` taken out of an error's message: a transport or a server may
 * echo a key or a header, and the message is kept in the conversation.
 */
async function* withoutSecrets(
	events: AsyncIterable<AssistantMessageEvent>,
	secrets: Secrets,
): AsyncGenerator<AssistantMessageEvent> {
	for await (const event of events) {
		const text = event.type === "error" ? event.error.errorMessage : undefined;
		if (event.type !== "error" || text === undefined) {
			yield event;
			continue;
		}
		const clean = redacted(text, secrets);
		yield clean === text ? event : { ...event, error: { ...event.error, errorMessage: clean } };
	}
}

/** `text` with every value of `secrets` taken out, or withheld whole where one is too short to take out. */
function redacted(text: string, secrets: Secrets): string {
	if (secrets.unsafe) return WITHHELD_TEXT;
	let clean = text;
	// Longest first: a value inside another is taken out with it.
	for (const secret of secrets.values) clean = clean.replaceAll(secret, "[redacted]");
	return clean;
}

/** An error's text withheld: it could quote a configured value too short to take out of it. */
const WITHHELD_TEXT =
	"The provider refused the request. Its error message is hidden because it might contain a configured key or header.";

/** The options a request's auth sets: its key, headers and provider settings (of a chat, image or classifier request). */
type AuthOptions = Pick<StreamOptions, "apiKey" | "headers" | "env" | "signal">;

/** The refusal of a request whose model's definition changed meanwhile (the server's `pi.providers.stale`). */
const STALE = providersPlugin.id("stale");

/**
 * `options` with a bound request's auth: its key (an explicit key in the options wins, as pi-ai's `Models` does), its
 * provider settings under the options' own, and the headers merged once (the definition's catalog headers, the
 * auth's, the request's own).
 */
function withAuth<O extends AuthOptions>(options: O | undefined, defined: BoundDefined, auth: RequestAuth): O {
	const env = auth.env !== undefined || options?.env !== undefined ? { ...auth.env, ...options?.env } : undefined;
	// A spread of `O` widens to its fields; every field set here is one of a stream's options.
	return {
		...options,
		apiKey: options?.apiKey ?? auth.auth.apiKey,
		headers: mergeHeaders(mergeHeaders(defined.headers, auth.auth.headers), options?.headers),
		env,
	} as O;
}
