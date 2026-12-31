import type { Model } from "../../src/types.ts";
import { addMissing, defineProvider, mergeThinking, modelsDevModels } from "../define.ts";

// Redundant variants, left out of pi's built-in catalog.
const EXCLUDED_MODEL_IDS = new Set(["grok-4.20-0309-non-reasoning", "grok-4.20-0309-reasoning"]);

// Limited enterprise beta, not yet listed by models.dev. Prices include the beta's 50% discount.
// https://docs.grok.com/developers/grok-5-beta
const GROK_5_BETA: Model<"openai-responses"> = {
	id: "grok-5-beta",
	name: "Grok 5 Beta",
	api: "openai-responses",
	provider: "xai",
	baseUrl: "https://api.grok.com/v1",
	reasoning: true,
	input: ["text", "image"],
	contextWindow: 576000,
	// Documented default budget, including reasoning and tool calls, not a separate text-only limit.
	maxTokens: 128000,
	thinkingLevelMap: { off: null, minimal: null, low: "low", medium: "medium", high: "high", xhigh: null, max: "max" },
	compat: { supportsLongCacheRetention: false },
	cost: {
		input: 1,
		output: 3,
		cacheRead: 0.1,
		cacheWrite: 0,
		tiers: [
			{
				// Pi's threshold is exclusive; Grok charges the higher rates at 256k prompt tokens.
				inputTokensAbove: 255999,
				input: 2,
				output: 6,
				cacheRead: 0.2,
				cacheWrite: 0,
			},
		],
	},
};

export default defineProvider({
	id: "xai",
	models: (ctx) =>
		addMissing(
			modelsDevModels(ctx, "xai", {
				api: "openai-responses",
				baseUrl: "https://api.x.ai/v1",
				compat: { supportsLongCacheRetention: false },
				include: (source) => !EXCLUDED_MODEL_IDS.has(source.id),
			}),
			[GROK_5_BETA],
		),
	finalize: (model) => {
		// Models without verified effort options must not send the undocumented
		// "none"/"minimal" efforts.
		if (model.api === "openai-responses" && model.thinkingLevelMap === undefined) {
			mergeThinking(model, { off: null, minimal: null });
		}
	},
});
