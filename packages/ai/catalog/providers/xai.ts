import { defineProvider, mergeThinking, modelsDevModels } from "../define.ts";

// Redundant variants, left out of pi's built-in catalog.
const EXCLUDED_MODEL_IDS = new Set(["grok-4.20-0309-non-reasoning", "grok-4.20-0309-reasoning"]);

export default defineProvider({
	id: "xai",
	models: (ctx) =>
		modelsDevModels(ctx, "xai", {
			api: "openai-responses",
			baseUrl: "https://api.x.ai/v1",
			compat: { supportsLongCacheRetention: false },
			include: (source) => !EXCLUDED_MODEL_IDS.has(source.id),
		}),
	finalize: (model) => {
		// Models without verified effort options must not send the undocumented
		// "none"/"minimal" efforts.
		if (model.api === "openai-responses" && model.thinkingLevelMap === undefined) {
			mergeThinking(model, { off: null, minimal: null });
		}
	},
});
