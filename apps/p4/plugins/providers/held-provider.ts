// A held model provider's provider on a session's worker (`heldProvider`, p3's `loginProvider`): registered under the
// model provider thing's id, so two model providers of one pi-ai provider are two providers and a `ModelChoice`
// `{ provider, model }` is Durable's `ModelRef { provider, modelId }` by name. Its models are the definitions the
// session's models in use fetched (`ModelsInUse`); each request is made by its kind's request code (loaded once, at
// the first request), on the model as the provider holds it now with its provider id restored to pi-ai's and the
// request's address kept (the auth's per-credential endpoint pi-ai laid over it), with the auth the thing's
// `authorize` gives at that request (as the agent: Use taken back refuses the next request; the value lives in memory
// for that request only). A model no longer held is refused, never sent.

import {
	type Api,
	BACKGROUND_CONTEXT,
	type KindName,
	type Model,
	PluginError,
	type Provider,
} from "@earendil-works/p4/v1";
import { lazyStream } from "@earendil-works/p4/v1/worker";
import type { InterfaceHeld } from "@earendil-works/p4/v1/worker/harness";
import type { ModelProviderV1, ProviderId } from "./contract.ts";
import { NOT_OFFERED } from "./own.ts";

/** What a held provider reads of the session: its definitions now, and its kind's request code (loaded once). */
export type ProviderSource = {
	/** Model provider `provider`'s models as fetched, under its id (the same array while they are unchanged). */
	readonly models: (provider: ProviderId) => readonly Model<Api>[];
	/** The request code of kind `kind`: pi-ai's provider, loaded at its first use. */
	readonly code: (kind: KindName) => Promise<Provider>;
};

/** Model provider `held`'s provider: see the file's head. */
export function heldProvider(held: InterfaceHeld<typeof ModelProviderV1>, source: ProviderSource): Provider {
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
				// The request's own address kept: pi-ai lays the auth's per-credential endpoint over it (Copilot's).
				return run(provider, { ...now, baseUrl: model.baseUrl, provider: provider.id });
			},
			undefined,
			signal,
		);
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
			later(model, options?.signal, (provider, restored) => provider.stream(restored, context, options)),
		streamSimple: (model, context, options) =>
			later(model, options?.signal, (provider, restored) => provider.streamSimple(restored, context, options)),
	};
}
