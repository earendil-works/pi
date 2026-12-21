// The request code of each API a compatible endpoint speaks, on a session's worker: pi-ai's lazy factories
// (`/v1/worker`), each made at its first request (`CompatibleStreams`), and the compatible kind's request code
// (`compatibleProvider`), which sends each request through the code of its model's API. A built-in kind's custom model on
// one of these APIs its pi-ai provider doesn't stream goes the same way (`models-in-use.ts`).

import type { Api, Provider } from "@earendil-works/pi-roam/v1";
import { PluginError } from "@earendil-works/pi-roam/v1";
import {
	anthropicMessagesApi,
	googleGenerativeAIApi,
	mistralConversationsApi,
	openAICompletionsApi,
	openAIResponsesApi,
	type ProviderStreams,
} from "@earendil-works/pi-roam/v1/worker";
import { COMPATIBLE_APIS, COMPATIBLE_NAME, COMPATIBLE_TYPE, type CompatibleApi } from "./contract.ts";
import { isCompatibleApi } from "./own.ts";
import { providersPlugin } from "./plugin.ts";

/** pi-ai's request code of each API a compatible endpoint speaks. */
const FACTORIES: Record<CompatibleApi, () => ProviderStreams> = {
	"openai-completions": openAICompletionsApi,
	"openai-responses": openAIResponsesApi,
	"anthropic-messages": anthropicMessagesApi,
	"google-generative-ai": googleGenerativeAIApi,
	"mistral-conversations": mistralConversationsApi,
};

/** The request code of each API a compatible endpoint speaks, made at its first use and kept by its owner. */
export class CompatibleStreams {
	readonly #made = new Map<CompatibleApi, ProviderStreams>();

	/** The request code of API `api`; refused for one no compatible endpoint speaks. */
	of(api: Api): ProviderStreams {
		if (!isCompatibleApi(api)) {
			throw new PluginError(providersPlugin.id("no-code"), `providers: no request code for the API ${api}`);
		}
		let made = this.#made.get(api);
		if (made === undefined) {
			made = FACTORIES[api]();
			this.#made.set(api, made);
		}
		return made;
	}
}

/**
 * The compatible kind's request code: pi-ai's provider shape whose requests go through the code of their model's API
 * (`streams`). It lists no models and resolves no auth of its own: the held provider gives both.
 */
export function compatibleProvider(streams: CompatibleStreams): Provider {
	return {
		id: COMPATIBLE_TYPE,
		name: COMPATIBLE_NAME,
		auth: { apiKey: { name: "API key", resolve: async () => undefined } },
		chatApis: COMPATIBLE_APIS,
		getModels: () => [],
		stream: (model, context, options) => streams.of(model.api).stream(model, context, options),
		streamSimple: (model, context, options) => streams.of(model.api).streamSimple(model, context, options),
	};
}
