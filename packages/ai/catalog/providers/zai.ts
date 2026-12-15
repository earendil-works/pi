import type { Model } from "../../src/types.ts";
import { defineProvider, modelsDevModels, type ProviderContext } from "../define.ts";
import { getEffortThinkingLevelMap } from "../reasoning.ts";
import { modelsDevCost, modelsDevModelsOfType } from "../sources/models-dev.ts";

/** The Z.AI coding plans. The international and China plans list the same models. */
export function zaiCodingPlanModels(ctx: ProviderContext, source: string, baseUrl: string) {
	// Coding-plan entries carry plan prices; show the pay-as-you-go API rates.
	const apiModels = new Map(
		modelsDevModelsOfType(ctx.sources.modelsDev, "zai", "chat").map((model) => [model.id, model]),
	);
	return modelsDevModels(ctx, source, {
		api: "openai-completions",
		baseUrl,
		map: (model, source): Model<"openai-completions"> => {
			const thinkingLevelMap = getEffortThinkingLevelMap(source.reasoningOptions ?? []);
			const apiModel = apiModels.get(model.id);
			return {
				...model,
				...(thinkingLevelMap ? { thinkingLevelMap } : {}),
				cost: modelsDevCost(apiModel?.source.cost ? apiModel.cost : source.cost),
				compat: {
					thinkingFormat: "zai",
					...(thinkingLevelMap ? { supportsReasoningEffort: true } : {}),
					zaiToolStream: true,
				},
			};
		},
	});
}

export const ZAI_COMPLETIONS_COMPAT = {
	supportsStore: false,
	supportsReasoningEffort: false,
	maxTokensField: "max_tokens",
	thinkingFormat: "zai",
	supportsStrictMode: true,
} as const;

export default defineProvider({
	id: "zai",
	models: (ctx) => zaiCodingPlanModels(ctx, "zai-coding-plan", "https://api.z.ai/api/coding/paas/v4"),
	compat: { "openai-completions": ZAI_COMPLETIONS_COMPAT },
});
