import type { Model, OpenAICompletionsCompat } from "../../src/types.ts";
import { defineProvider, modelsDevModels, type ProviderContext } from "../define.ts";
import { getEffortThinkingLevelMap } from "../reasoning.ts";

// Qwen Token Plan: QwenCloud (international) and Qianwen AI Platform (China). Each region has its
// own endpoint and API keys (sk-sp- prefix). models.dev lists them as "alibaba-token-plan[-cn]".
// The former token-plan.{ap-southeast-1,cn-beijing}.maas.aliyuncs.com hosts resolve to the same
// gateways and keep working for configurations that still name them.
// https://docs.qwencloud.com/developer-guides/getting-started/regions
// https://platform.qianwenai.com/docs/developer-guides/clients-and-developer-tools/other-tools
export const INTERNATIONAL_BASE_URL = "https://token-plan.maas.qwencloudapi.com/compatible-mode/v1";
export const CN_BASE_URL = "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1";

const COMPAT: OpenAICompletionsCompat = {
	thinkingFormat: "qwen",
	supportsStore: false,
	supportsReasoningEffort: true,
};
const FALLBACK_THINKING_LEVELS = {
	minimal: null,
	low: null,
	medium: null,
	high: "high",
	xhigh: null,
	max: "max",
} as const;
const REASONING_EFFORT_FALLBACK_MODEL_IDS = new Set(["glm-5", "glm-5.1"]);

export function qwenTokenPlanModels(ctx: ProviderContext, source: string, baseUrl: string, modelIds?: Set<string>) {
	return modelsDevModels(ctx, source, {
		api: "openai-completions",
		baseUrl,
		recordReasoning: false,
		// models.dev marks models dropped from the Token Plan lists deprecated, e.g. qwen3.8-max-preview,
		// deepseek-v3.2 and deepseek-v4-flash.
		skipDeprecated: true,
		include: (model) => !modelIds || modelIds.has(model.id),
		map: (model, source): Model<"openai-completions"> => {
			const options = source.reasoningOptions ?? [];
			const effortLevels = getEffortThinkingLevelMap(options);
			// The qwen format turns thinking off with enable_thinking: false, not with a reasoning_effort value,
			// so a model with the toggle supports off even when its effort values lack "none" (#12996).
			const thinkingLevelMap =
				effortLevels && effortLevels.off === null && options.some((option) => option.type === "toggle")
					? { ...effortLevels, off: undefined }
					: (effortLevels ??
						(REASONING_EFFORT_FALLBACK_MODEL_IDS.has(model.id) ? FALLBACK_THINKING_LEVELS : undefined));
			if (thinkingLevelMap) return { ...model, compat: COMPAT, thinkingLevelMap };
			// Toggle-only models otherwise think up to the whole response limit. thinking_budget caps them; it is
			// only for models without effort levels, because the gateway rejects it next to reasoning_effort
			// (#12996). Kimi's entries list a budget without a range and stay uncapped until verified.
			const hasBudgetRange = options.some((option) => option.type === "budget_tokens" && option.max !== undefined);
			return {
				...model,
				compat: {
					...COMPAT,
					supportsReasoningEffort: false,
					...(hasBudgetRange ? { thinkingTokenBudgetField: "thinking_budget" as const } : {}),
				},
			};
		},
	});
}

export const QWEN_COMPLETIONS_COMPAT = { supportsStrictMode: true } as const;

export default defineProvider({
	id: "qwen-token-plan",
	models: (ctx) => qwenTokenPlanModels(ctx, "alibaba-token-plan", INTERNATIONAL_BASE_URL),
	compat: { "openai-completions": QWEN_COMPLETIONS_COMPAT },
});
