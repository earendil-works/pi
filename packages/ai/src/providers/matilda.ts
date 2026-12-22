import { openAICompletionsApi } from "../api/openai-completions.lazy.ts";
import { envApiKeyAuth, lazyOAuth } from "../auth/helpers.ts";
import { loadMatildaOAuth } from "../auth/oauth/load.ts";
import { createProvider, type Provider } from "../models.ts";
import type { Model, ModelInputModality } from "../types.ts";

const MATILDA_BASE_URL = "https://matilda.com/api/v1/code";

/** Matches the default model in Matilda Code; the authenticated `/models` response may replace it. */
const MATILDA_CODE: Model<"openai-completions"> = {
  id: "matilda-code-1.0",
  name: "Matilda K3.1 Pro",
  api: "openai-completions",
  provider: "matilda",
  baseUrl: MATILDA_BASE_URL,
  reasoning: true,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1_048_576,
  maxTokens: 65_536,
  compat: { maxTokensField: "max_tokens" },
};

/** Matilda exposes its account-specific models at the same endpoint used by Matilda Code. */
export function matildaProvider(): Provider<"openai-completions"> {
  return createProvider({
    id: "matilda",
    name: "Matilda",
    auth: {
      apiKey: envApiKeyAuth("Matilda API key", ["MATILDA_API_KEY"]),
      oauth: lazyOAuth({ name: "Matilda", load: loadMatildaOAuth }),
    },
    models: [MATILDA_CODE],
    baseUrl: MATILDA_BASE_URL,
    fetchModels: async (context) => {
      const key =
        context.credential?.type === "oauth"
          ? context.credential.access
          : context.credential?.key;
      if (!key) return [];
      const response = await fetch(
        `${(context.baseUrl ?? MATILDA_BASE_URL).replace(/\/+$/, "")}/models`,
        {
          headers: {
            accept: "application/json",
            authorization: `Bearer ${key}`,
          },
          signal: AbortSignal.any([
            context.signal,
            AbortSignal.timeout(15_000),
          ]),
        },
      );
      if (response.status === 404) return [];
      if (!response.ok)
        throw new Error(
          `Matilda model catalog request failed: ${response.status}`,
        );
      const body: unknown = await response.json();
      if (
        typeof body !== "object" ||
        body === null ||
        !("data" in body) ||
        !Array.isArray(body.data)
      ) {
        throw new Error("Invalid Matilda model catalog response");
      }
      return body.data.flatMap((entry): Model<"openai-completions">[] => {
        if (
          typeof entry !== "object" ||
          entry === null ||
          !("id" in entry) ||
          typeof entry.id !== "string"
        )
          return [];
        const name =
          "name" in entry && typeof entry.name === "string"
            ? entry.name
            : entry.id;
        const modalities =
          "input_modalities" in entry && Array.isArray(entry.input_modalities)
            ? entry.input_modalities.filter(
                (input: unknown): input is ModelInputModality =>
                  input === "text" || input === "image",
              )
            : undefined;
        return [
          {
            ...MATILDA_CODE,
            id: entry.id,
            name,
            ...(modalities?.length ? { input: modalities } : {}),
          },
        ];
      });
    },
    getDefaultModelId: () => MATILDA_CODE.id,
    api: openAICompletionsApi(),
  });
}
