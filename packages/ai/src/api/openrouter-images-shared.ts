import { calculateCost } from "../models.ts";
import type { AssistantImages, ImageApi, ImageContent, ImageModel, Usage } from "../types.ts";
import { applyOpenRouterReportedCost, type OpenRouterUsageAccounting } from "../utils/openrouter-cost.ts";
import { isRecord } from "./json-request.ts";

export function failImageResult(output: AssistantImages, message: string): AssistantImages {
	output.stopReason = "error";
	output.errorMessage = message;
	return output;
}

export function finiteNonNegative(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

export function parseOpenRouterError(value: unknown): string | undefined {
	if (!isRecord(value)) return undefined;
	if (typeof value.message === "string" && value.message.trim().length > 0) {
		return value.message.trim();
	}
	if ((typeof value.code === "string" || typeof value.code === "number") && String(value.code).trim().length > 0) {
		return `Provider error (${String(value.code).trim()})`;
	}
	return undefined;
}

export function parseDataUrl(value: string): ImageContent | undefined {
	const matches = value.match(/^data:([^;]+);base64,(.+)$/);
	if (!matches) return undefined;
	return { type: "image", mimeType: matches[1], data: matches[2] };
}

export function parseOpenRouterImageUsage(
	value: unknown,
	model: ImageModel<ImageApi>,
	options?: { allowDirectCostWithoutByok?: boolean },
): Usage | undefined {
	if (!isRecord(value)) return undefined;
	const promptTokens = finiteNonNegative(value.prompt_tokens);
	const promptDetails = isRecord(value.prompt_tokens_details) ? value.prompt_tokens_details : undefined;
	const reportedCachedTokens = finiteNonNegative(promptDetails?.cached_tokens);
	const cacheWriteTokens = finiteNonNegative(promptDetails?.cache_write_tokens);
	const cacheReadTokens =
		cacheWriteTokens > 0 ? Math.max(0, reportedCachedTokens - cacheWriteTokens) : reportedCachedTokens;
	const input = Math.max(0, promptTokens - cacheReadTokens - cacheWriteTokens);
	const output = finiteNonNegative(value.completion_tokens);
	const completionDetails = isRecord(value.completion_tokens_details) ? value.completion_tokens_details : undefined;
	const reportedImageTokens = completionDetails?.image_tokens;
	const usage: Usage = {
		input,
		output,
		cacheRead: cacheReadTokens,
		cacheWrite: cacheWriteTokens,
		// completion_tokens already includes reasoning_tokens.
		reasoning: finiteNonNegative(completionDetails?.reasoning_tokens),
		// Undefined, not 0, when OpenRouter omits the split: 0 would claim no image tokens.
		...(typeof reportedImageTokens === "number" && Number.isFinite(reportedImageTokens) && reportedImageTokens >= 0
			? { imageOutput: reportedImageTokens }
			: {}),
		totalTokens: Math.max(input + output + cacheReadTokens + cacheWriteTokens, finiteNonNegative(value.total_tokens)),
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
	calculateCost(model, usage);
	if (typeof value.is_byok === "boolean") {
		applyOpenRouterReportedCost(usage, value as unknown as OpenRouterUsageAccounting);
	} else if (
		options?.allowDirectCostWithoutByok &&
		typeof value.cost === "number" &&
		Number.isFinite(value.cost) &&
		value.cost >= 0
	) {
		// POST /api/v1/images may report `usage.cost` directly without `is_byok`.
		usage.cost.total = value.cost;
		usage.cost.totalFromProvider = true;
	}
	return usage;
}
