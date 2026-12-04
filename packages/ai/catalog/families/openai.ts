// OpenAI GPT models: facts that hold on every host that serves them.

import type { Api, Model, ModelCost } from "../../src/types.ts";
import { type ChatModel, mergeCompat, mergeThinking } from "../define.ts";
import { roundCost } from "../sources/models-dev.ts";

export const OPENAI_LONG_CONTEXT_INPUT_THRESHOLD = 272000;

/** OpenAI bills prompts above 272K input tokens at 2x input and 1.5x output rates. */
export function withOpenAiLongContextPricing(cost: ModelCost): ModelCost {
	return {
		...cost,
		tiers: [
			{
				inputTokensAbove: OPENAI_LONG_CONTEXT_INPUT_THRESHOLD,
				input: roundCost(cost.input * 2),
				output: roundCost(cost.output * 1.5),
				cacheRead: roundCost(cost.cacheRead * 2),
				cacheWrite: roundCost(cost.cacheWrite * 2),
			},
		],
	};
}

// Keep current OpenAI prices authoritative until models.dev and passthrough
// catalogs catch up.
// https://developers.openai.com/api/docs/pricing
export const OPENAI_STANDARD_COSTS: Record<string, ModelCost> = {
	"gpt-5.6-luna": { input: 0.2, output: 1.2, cacheRead: 0.02, cacheWrite: 0.25 },
	"gpt-5.6-sol": { input: 4, output: 20, cacheRead: 0.4, cacheWrite: 5 },
	"gpt-5.6-terra": { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 2.5 },
	"gpt-6-astra": { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 },
	"gpt-6-luna": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
	"gpt-6-sol": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
	"gpt-6.1-sol": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
	"gpt-6.1-terra": { input: 1, output: 5, cacheRead: 0.05, cacheWrite: 1.25 },
	"gpt-6.2-astra": { input: 8, output: 40, cacheRead: 0.4, cacheWrite: 10 },
	"gpt-6.2-sol": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
};

/**
 * GPT-6 Luna on the Decisions API bills input tokens only, with the same long-context multiplier as
 * chat requests. Usage reports cache reads and writes within input_tokens; they are priced at the input
 * rate, so splitting them out of input does not change the cost.
 * https://developers.openai.com/api/docs/guides/decisions
 */
export const OPENAI_DECISIONS_COST: ModelCost = withOpenAiLongContextPricing({
	input: 0.1,
	output: 0,
	cacheRead: 0.1,
	cacheWrite: 0.1,
});

/** The standard price of an OpenAI model with long-context pricing. */
export function openAiStandardCost(id: string): ModelCost {
	return withOpenAiLongContextPricing(OPENAI_STANDARD_COSTS[id]);
}

// GPT-5.5 and older put tools loaded through tool search or additional_tools in a namespace named
// after the tool and reject replayed calls without it, so history from other models fails there
// (#11415). Like Codex, dynamic tool loading therefore starts with GPT-5.6, which does not do this.
/** Models that accept tool search and `additional_tools`. */
export const OPENAI_TOOL_SEARCH_MODEL_IDS = new Set([
	"gpt-5.6-sol",
	"gpt-5.6-terra",
	"gpt-5.6-luna",
	"gpt-6-astra",
	"gpt-6-sol",
	"gpt-6-luna",
	"gpt-6.1-sol",
	"gpt-6.1-terra",
	"gpt-6.2-astra",
	"gpt-6.2-sol",
]);
// OpenAI documents configuration_update for the GPT-6 family; the Codex backend applies it to the
// same models (verified November 2026).
// https://developers.openai.com/api/docs/guides/reasoning
/** Models that take reasoning effort changes as configuration_update input items. */
export const OPENAI_MID_CONVO_EFFORT_MODEL_IDS = new Set([
	"gpt-6-astra",
	"gpt-6-sol",
	"gpt-6-luna",
	"gpt-6.1-sol",
	"gpt-6.1-terra",
	"gpt-6.2-astra",
	"gpt-6.2-sol",
]);
/** Models that accept mid-conversation developer messages. */
export const OPENAI_MID_CONVO_MODEL_IDS = new Set([
	"gpt-5.4",
	"gpt-5.4-mini",
	"gpt-5.4-pro",
	"gpt-5.5",
	...OPENAI_TOOL_SEARCH_MODEL_IDS,
]);

// Models that accept reasoning.effort "none" on the Responses API.
const OPENAI_NONE_EFFORT_MODEL_IDS = new Set([
	"gpt-5.1",
	"gpt-5.2",
	"gpt-5.3-codex",
	"gpt-5.4",
	"gpt-5.4-mini",
	"gpt-5.4-nano",
	"gpt-5.5",
	"gpt-5.6-sol",
	"gpt-5.6-terra",
	"gpt-5.6-luna",
	"gpt-6-sol",
	"gpt-6-luna",
]);

/**
 * Maps thinking level off to reasoning effort none on hosts that pass it to OpenAI's models. Without
 * it, off sends no effort, and models with supportsTemperature "effort-none" never send temperature.
 */
export function enableOpenAiNoneEffort(model: ChatModel): void {
	if (OPENAI_NONE_EFFORT_MODEL_IDS.has(model.id)) mergeThinking(model, { off: "none" });
}

const RESPONSES_APIS = new Set<Api>(["openai-responses", "azure-openai-responses", "openai-codex-responses"]);

function isResponsesApi(model: ChatModel): boolean {
	return RESPONSES_APIS.has(model.api);
}

function stripOpenAiPrefix(modelId: string): string {
	return modelId.replace(/^(?:openai\/|(?:[a-z]+\.)?openai\.)/, "");
}

// OpenAI's GPT-5.2, GPT-5.4 and GPT-6 guides: GPT-5.1+ and GPT-6 accept temperature only with
// reasoning effort none, the first GPT-5 models (gpt-5, gpt-5-mini, ...) and o-series models never.
// Models without a none effort never send it, so "effort-none" also covers GPT-6.2 and GPT-6 Astra.
function openAiTemperatureSupport(id: string): "effort-none" | false | undefined {
	if (/^gpt-5(?:-|$)|^o[134](?:-|$)/.test(id)) return false;
	if (/^gpt-(?:5\.|6(?:[.-]|$))/.test(id)) return "effort-none";
	return undefined;
}

export function supportsOpenAiXhigh(modelId: string): boolean {
	return (
		modelId.includes("gpt-5.2") ||
		modelId.includes("gpt-5.3") ||
		modelId.includes("gpt-5.4") ||
		modelId.includes("gpt-5.5") ||
		modelId.includes("gpt-5.6") ||
		modelId.includes("gpt-6")
	);
}

const GPT_6_MODEL_IDS = new Set([
	"gpt-6-astra",
	"gpt-6-sol",
	"gpt-6-luna",
	"gpt-6.1-sol",
	"gpt-6.1-terra",
	"gpt-6.2-astra",
	"gpt-6.2-sol",
]);
// GPT-6 models that reject reasoning.effort "none", so `off` is unavailable. For GPT-6.2 see
// https://developers.openai.com/api/docs/models/gpt-6.2-sol
const GPT_6_NO_NONE_EFFORT_MODEL_IDS = new Set(["gpt-6-astra", "gpt-6.1-sol", "gpt-6.2-astra", "gpt-6.2-sol"]);

/** Thinking levels and compatibility of GPT models on any host. */
export function applyOpenAiFamilyRules(model: ChatModel): void {
	const id = stripOpenAiPrefix(model.id);
	if ((model.api === "openai-responses" || model.api === "azure-openai-responses") && id.startsWith("gpt-5")) {
		mergeThinking(model, { off: null });
	}
	if (GPT_6_MODEL_IDS.has(id) && isResponsesApi(model)) {
		mergeThinking(model, {
			// All reject "minimal" (verified on Codex, October 2026).
			off: GPT_6_NO_NONE_EFFORT_MODEL_IDS.has(id) ? null : "none",
			minimal: null,
			low: "low",
			medium: "medium",
			high: "high",
			xhigh: "xhigh",
			max: "max",
		});
	}
	if (supportsOpenAiXhigh(id)) {
		mergeThinking(model, { xhigh: "xhigh" });
	}
	if (
		(id.includes("gpt-5.6") || id.includes("gpt-6")) &&
		(isResponsesApi(model) || model.api === "openai-completions")
	) {
		mergeThinking(model, { max: "max" });
	}
	if (id.endsWith("gpt-5.5-pro")) {
		mergeThinking(model, { off: null, minimal: null, low: null });
	}
	const temperatureSupport = openAiTemperatureSupport(id);
	if (temperatureSupport === undefined) return;
	// The rules describe reasoning models. A model without reasoning, like gpt-5-chat or gpt-5.2-chat,
	// sends no effort, so "effort-none" would drop temperature on every request, and false would drop
	// it on a model that may accept it. Leave such models to the source's data.
	if (!model.reasoning) return;
	// openai-codex-responses never sends temperature, so its models carry no value.
	if (
		model.api === "openai-responses" ||
		model.api === "azure-openai-responses" ||
		model.api === "openai-completions"
	) {
		const openAiModel = model as Model<"openai-responses" | "azure-openai-responses" | "openai-completions">;
		// Never loosen a source's per-model data, such as OpenRouter's supported_parameters.
		if (openAiModel.compat?.supportsTemperature !== false) {
			mergeCompat(openAiModel, { supportsTemperature: temperatureSupport });
		}
	} else if (model.api === "anthropic-messages" || model.api === "bedrock-converse-stream") {
		// With reasoning off these adapters send no effort to OpenAI models, so the model's default
		// effort applies and temperature is rejected.
		mergeCompat(model as Model<"anthropic-messages" | "bedrock-converse-stream">, { supportsTemperature: false });
	}
}

/**
 * OpenAI custom grammar tools on Responses endpoints. OpenAI rejects
 * `type: "custom"` tools for pre-GPT-5 models (gpt-4.x, gpt-4o, o-series).
 */
export function enableOpenAiGrammarTools(model: ChatModel): void {
	if (!isResponsesApi(model)) return;
	const match = /^gpt-(\d+)/.exec(model.id);
	if (!match || Number(match[1]) < 5) return;
	mergeCompat(model as Model<"openai-responses">, { supportsOpenAIGrammarTools: true });
}

/**
 * Newer OpenAI Responses models accept developer messages after the
 * conversation has started. Proxies that pass them through also pass
 * `additional_tools` items through unchanged, for the models that accept them.
 */
export function enableOpenAiMidConvoSystemMessages(model: ChatModel, options: { proxy: boolean }): void {
	if (model.api !== "openai-responses" && model.api !== "openai-codex-responses") return;
	if (!OPENAI_MID_CONVO_MODEL_IDS.has(model.id)) return;
	mergeCompat(model as Model<"openai-responses">, {
		supportsMidConvoSystemMessages: true,
		...(options.proxy && OPENAI_TOOL_SEARCH_MODEL_IDS.has(model.id) ? { supportsAdditionalTools: true } : {}),
	});
}
