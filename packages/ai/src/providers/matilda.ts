import { openAICompletionsApi } from "../api/openai-completions.lazy.ts";
import { envApiKeyAuth, lazyOAuth } from "../auth/helpers.ts";
import { loadMatildaOAuth } from "../auth/oauth/load.ts";
import { createProvider, type Provider } from "../models.ts";
import type { Model } from "../types.ts";

const MATILDA_CHAT: Model<"openai-completions"> = {
	id: "matilda-chat",
	name: "Matilda",
	api: "openai-completions",
	provider: "matilda",
	baseUrl: "https://matilda.com/api/v1",
	reasoning: false,
	input: ["text"],
	cost: { input: 1, output: 5, cacheRead: 0.05, cacheWrite: 0 },
	// Maincode's public getting-started example sets this output cap; the served model's context limit is unpublished.
	contextWindow: 128000,
	maxTokens: 16000,
	compat: { maxTokensField: "max_tokens" },
};

/** Matilda's documented OpenAI-compatible model, available through an API key or Matilda account SSO. */
export function matildaProvider(): Provider<"openai-completions"> {
	return createProvider({
		id: "matilda",
		name: "Matilda",
		auth: {
			apiKey: envApiKeyAuth("Matilda API key", ["MATILDA_API_KEY"]),
			oauth: lazyOAuth({ name: "Matilda", load: loadMatildaOAuth }),
		},
		models: [MATILDA_CHAT],
		api: openAICompletionsApi(),
	});
}
