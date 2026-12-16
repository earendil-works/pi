// OpenRouter's per-key model list (`personalizeOpenRouterCatalog`), apart from the provider and its model data so a
// host can personalize a catalog without loading them.

import type { RefreshModelsContext } from "../models.ts";
import type { AnyModel } from "../types.ts";
import { isModelType } from "../utils/model-operations.ts";
import { type OpenRouterModel, openRouterCost } from "./openrouter-api.ts";

/** OpenRouter's API address, the provider's default. */
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

const OPENROUTER_USER_MODELS_TIMEOUT_MS = 15_000;

/** What `personalizeOpenRouterCatalog` reads of a refresh: the key, the provider's address and the refresh's signal. */
export type PersonalizeContext = Pick<RefreshModelsContext, "credential" | "baseUrl" | "signal">;

/**
 * Restrict an OpenRouter catalog to the chat models the key may use, with the key's limits and
 * prices from `GET /models/user`. Image and classifier models are returned unchanged. A missing
 * limit keeps the catalog value. The request uses the provider's configured base URL, so regional
 * endpoints such as `https://us.openrouter.ai/api/v1` apply their region's filtering. When the
 * endpoint rejects the key (401/403) or does not exist (404), for example with a proxy configured
 * in models.json, the catalog is returned unchanged.
 */
export async function personalizeOpenRouterCatalog(
	catalog: readonly AnyModel[],
	context: PersonalizeContext,
): Promise<readonly AnyModel[]> {
	const key = context.credential?.type === "oauth" ? context.credential.access : context.credential?.key;
	if (!key) return catalog;
	const response = await fetch(`${(context.baseUrl ?? OPENROUTER_BASE_URL).replace(/\/+$/, "")}/models/user`, {
		headers: { accept: "application/json", authorization: `Bearer ${key}` },
		signal: AbortSignal.any([context.signal, AbortSignal.timeout(OPENROUTER_USER_MODELS_TIMEOUT_MS)]),
	});
	if (response.status === 401 || response.status === 403 || response.status === 404) return catalog;
	if (!response.ok) throw new Error(`OpenRouter model list request failed: ${response.status}`);
	const body: unknown = await response.json();
	if (typeof body !== "object" || body === null || !("data" in body) || !Array.isArray(body.data)) {
		throw new Error("Invalid OpenRouter model list response");
	}
	const allowed = new Map<string, OpenRouterModel>();
	for (const entry of body.data as unknown[]) {
		if (typeof entry === "object" && entry !== null && "id" in entry && typeof entry.id === "string") {
			allowed.set(entry.id, entry as OpenRouterModel);
		}
	}
	return catalog.flatMap((model): AnyModel[] => {
		if (!isModelType(model, "chat")) return [model];
		const entry = allowed.get(model.id);
		if (!entry) return [];
		return [
			{
				...model,
				// `||`: OpenRouter reports a missing limit as absent, null or 0, like the generator's fallback.
				contextWindow: entry.top_provider?.context_length || entry.context_length || model.contextWindow,
				maxTokens: entry.top_provider?.max_completion_tokens || model.maxTokens,
				cost: entry.pricing ? openRouterCost(entry.pricing) : model.cost,
			},
		];
	});
}
