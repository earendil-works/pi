import type { Model } from "../../src/types.ts";
import { addMissing, defineProvider } from "../define.ts";
import { INTERNATIONAL_BASE_URL, QWEN_COMPLETIONS_COMPAT, qwenTokenPlanModels } from "./qwen-token-plan.ts";

// Token Plan Individual (Personal) text-model allowlist, verified 2026-12-15 against both regions' docs.
// It shares the international endpoint with a narrower catalog; qwen-token-plan-individual-cn uses it on the China endpoint.
// The dynamic "auto" router is not listed: it has no fixed model metadata.
// https://docs.qwencloud.com/token-plan/personal/token-plan-personal-overview
// https://platform.qianwenai.com/docs/token-plan/personal/token-plan-personal-overview
export const INDIVIDUAL_MODEL_IDS = new Set<string>([
	"deepseek-v4-flash-0731",
	"deepseek-v4-pro",
	"deepseek-v4-pro-0813",
	"deepseek-v4.1-flash",
	"deepseek-v4.1-flash-1017",
	"deepseek-v4.1-flash-1214",
	"glm-5.2",
	"glm-5.3",
	"glm-5.4",
	"qwen3.6-flash",
	"qwen3.7-max",
	"qwen3.7-plus",
	"qwen3.8-flash",
	"qwen3.8-max",
	"qwen4-max",
]);

// Released 2026-12-14. models.dev carries the model card (models/deepseek/deepseek-v4.1-flash-1214.toml) but no
// alibaba-token-plan row yet, so the generated catalog has no metadata for it. The values follow the V4.1 Flash
// family and were checked against the gateway on 2026-12-15: texts and images, tool calls, reasoning_content,
// enable_thinking false, reasoning_effort low, high and max, and max_tokens 384000 are accepted.
export const DEEPSEEK_V41_FLASH_1214: Model<"openai-completions"> = {
	id: "deepseek-v4.1-flash-1214",
	name: "DeepSeek V4.1 Flash 1214",
	api: "openai-completions",
	provider: "qwen-token-plan-individual",
	baseUrl: INTERNATIONAL_BASE_URL,
	reasoning: true,
	input: ["text", "image"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 1000000,
	maxTokens: 384000,
	compat: { supportsStrictMode: true, thinkingFormat: "qwen", supportsStore: false, supportsReasoningEffort: true },
	thinkingLevelMap: { minimal: null, low: "low", medium: null, high: "high", xhigh: null, max: "max" },
};

export default defineProvider({
	id: "qwen-token-plan-individual",
	models: (ctx) =>
		addMissing(qwenTokenPlanModels(ctx, "alibaba-token-plan", INTERNATIONAL_BASE_URL, INDIVIDUAL_MODEL_IDS), [
			DEEPSEEK_V41_FLASH_1214,
		]),
	compat: { "openai-completions": QWEN_COMPLETIONS_COMPAT },
});
