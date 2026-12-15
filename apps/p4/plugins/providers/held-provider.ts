// A held model provider's provider on a session's worker (`heldProvider`).
// Registered under the model provider thing's id, so two model providers of one pi-ai provider are two providers and a
// `ModelChoice` `{ provider, model }` is Durable's `ModelRef { provider, modelId }` by name. Each request keeps its
// address (the auth's per-credential endpoint pi-ai laid over it) and takes the auth the thing's `authorize` gives at
// that request, as the agent: Use taken back refuses the next request, and the value lives in memory for that request
// only. A model no longer held is refused, never sent.
// A request asks for the thing's prompt cache retention unless it asked for its own (a compaction's none), so the
// setting rules and pi-ai's `PI_CACHE_RETENTION` fallback never applies in a session; each request is told to `sent`
// for cache warming.

import {
	type Api,
	BACKGROUND_CONTEXT,
	type KindName,
	type Model,
	PluginError,
	type Provider,
} from "@earendil-works/p4/v1";
import { type AssistantMessageEventStream, lazyStream, type StreamOptions } from "@earendil-works/p4/v1/worker";
import type { InterfaceHeld } from "@earendil-works/p4/v1/worker/harness";
import type { SentRequest } from "./cache-warming.ts";
import type { ModelProviderV4, ProviderId } from "./contract.ts";
import { NOT_OFFERED } from "./own.ts";

/** What a held provider reads of the session: its definitions now, and its kind's request code (loaded once). */
export type ProviderSource = {
	/** Model provider `provider`'s models as fetched, under its id (the same array while they are unchanged). */
	readonly models: (provider: ProviderId) => readonly Model<Api>[];
	/** The request code of kind `kind`: pi-ai's provider, loaded at its first use. */
	readonly code: (kind: KindName) => Promise<Provider>;
	/** Told each request `streamSimple` sends, with its stream. */
	readonly sent: (stream: AssistantMessageEventStream, request: SentRequest) => void;
	/**
	 * Whether a request with `signal`, of `model` as the provider defines it now, may still be dispatched: asked after
	 * its auth, right before the request code sends it (a prompt cache refresh no longer wanted may not).
	 */
	readonly dispatchable: (signal: AbortSignal | undefined, model: Model<Api>) => boolean;
};

/** The source's two calls about a request's warming (`ProviderSource`'s `sent` and `dispatchable`). */
export type RequestWarming = Pick<ProviderSource, "sent" | "dispatchable">;

/** Model provider `held`'s provider: see the file's head. */
export function heldProvider(held: InterfaceHeld<typeof ModelProviderV4>, source: ProviderSource): Provider {
	const { thing, kind, ref } = held;
	const name = ref.info.value.providerName;
	/**
	 * A request of `model` made by the request code once it is loaded: the model as the provider holds it now, under
	 * pi-ai's provider id (request code checks it: `anthropic`, `github-copilot`); refused when it holds it no more.
	 */
	const later = (
		model: Model<Api>,
		signal: AbortSignal | undefined,
		run: (provider: Provider, model: Model<Api>) => ReturnType<Provider["streamSimple"]>,
	) =>
		lazyStream(
			model,
			async () => {
				const provider = await source.code(kind);
				const now = source.models(thing).find(({ id }) => id === model.id);
				if (now === undefined)
					throw new PluginError(NOT_OFFERED, `providers: ${thing} offers no model ${model.id}`);
				// The last step before the request code sends it, after its auth, with the model as defined now: a refresh
				// no longer wanted by then is not sent.
				if (!source.dispatchable(signal, now))
					throw new Error("providers: a prompt cache refresh no longer wanted is not sent");
				// The request's own address kept: pi-ai lays the auth's per-credential endpoint over it (Copilot's).
				return run(provider, { ...now, baseUrl: model.baseUrl, provider: provider.id });
			},
			undefined,
			signal,
		);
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
				resolve: async () => {
					const authorize = ref.authorize;
					if (authorize === undefined) return undefined;
					// On the agent's held reference; the request's own cancellation is pi-ai's.
					return authorize({}, BACKGROUND_CONTEXT);
				},
			},
		},
		getModels: () => source.models(thing),
		stream: (model, context, options) =>
			later(model, options?.signal, (provider, restored) => provider.stream(restored, context, retained(options))),
		streamSimple: (model, context, options) => {
			const sent = retained(options);
			const stream = later(model, options?.signal, (provider, restored) =>
				provider.streamSimple(restored, context, sent),
			);
			source.sent(stream, { provider: thing, model, messages: context.messages, options: sent });
			return stream;
		},
	};
}
