import { calculateCost } from "../models.ts";
import type {
	AssistantImages,
	ImageApi,
	ImageContent,
	ImageModel,
	ImagesContext,
	ImagesFunction,
	ImagesOptions,
	TextContent,
	Usage,
} from "../types.ts";
import { formatProviderError, normalizeProviderError } from "../utils/error-body.ts";
import { applyOpenRouterReportedCost, type OpenRouterUsageAccounting } from "../utils/openrouter-cost.ts";
import { readOpenRouterNativeFinishReason } from "../utils/openrouter-finish-reason.ts";
import { sanitizeSurrogates } from "../utils/sanitize-unicode.ts";
import { isRecord, postJsonRequest } from "./json-request.ts";

interface OpenRouterError {
	message?: string | null;
	code?: string | number | null;
}

interface OpenRouterRawUsage {
	prompt_tokens?: number;
	completion_tokens?: number;
	total_tokens?: number;
	prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
	completion_tokens_details?: { reasoning_tokens?: number; image_tokens?: number };
	cost?: number | null;
	is_byok?: boolean;
	cost_details?: OpenRouterUsageAccounting["cost_details"];
}

interface OpenRouterChatImageResponse {
	id?: string;
	choices?: Array<{
		finish_reason?: string | null;
		native_finish_reason?: string | null;
		error?: OpenRouterError;
		message?: {
			content?: string | null;
			images?: Array<{ image_url?: string | { url?: string } }>;
		};
	}>;
	usage?: OpenRouterRawUsage;
	error?: OpenRouterError;
}

function fail(output: AssistantImages, message: string): AssistantImages {
	output.stopReason = "error";
	output.errorMessage = message;
	return output;
}

function formatOpenRouterError(error: OpenRouterError | undefined): string | undefined {
	if (!error) return undefined;
	if (typeof error.message === "string" && error.message.trim().length > 0) {
		return error.message.trim();
	}
	if (error.code !== undefined && error.code !== null && String(error.code).trim().length > 0) {
		return `Provider error (${String(error.code).trim()})`;
	}
	return undefined;
}

function parseDataUrl(value: string): ImageContent | undefined {
	const matches = value.match(/^data:([^;]+);base64,(.+)$/);
	if (!matches) return undefined;
	return { type: "image", mimeType: matches[1], data: matches[2] };
}

/** Image generation over OpenRouter's chat completions endpoint. */
export const generateImages: ImagesFunction<ImagesOptions> = async (
	model: ImageModel<ImageApi>,
	context: ImagesContext,
	options?: ImagesOptions,
) => {
	const output: AssistantImages = {
		api: model.api,
		provider: model.provider,
		model: model.id,
		output: [],
		stopReason: "stop",
		timestamp: Date.now(),
	};

	try {
		const url = new URL("chat/completions", `${model.baseUrl.replace(/\/+$/u, "")}/`);
		const params = buildChatParams(model, context, options);
		// Image generation is billed per completed image, so default to no automatic retries.
		const body = await postJsonRequest("OpenRouter Images", url, model, params, {
			...options,
			maxRetries: options?.maxRetries ?? 0,
		});
		if (!isRecord(body)) return fail(output, "Provider returned an unexpected response");
		return parseChatResponse(body as OpenRouterChatImageResponse, model, output);
	} catch (error) {
		output.stopReason = options?.signal?.aborted ? "aborted" : "error";
		output.errorMessage = formatProviderError(normalizeProviderError(error));
		return output;
	}
};

function buildChatParams(model: ImageModel<ImageApi>, context: ImagesContext, options?: ImagesOptions) {
	const content = context.input.map((item) =>
		item.type === "text"
			? { type: "text" as const, text: sanitizeSurrogates(item.text) }
			: { type: "image_url" as const, image_url: { url: `data:${item.mimeType};base64,${item.data}` } },
	);
	const imageConfig = {
		...(options?.aspectRatio ? { aspect_ratio: options.aspectRatio } : {}),
		...(options?.size ? { image_size: options.size } : {}),
	};
	return {
		model: model.id,
		messages: [{ role: "user" as const, content }],
		stream: false,
		modalities: model.output.includes("text") ? (["image", "text"] as const) : (["image"] as const),
		...(Object.keys(imageConfig).length > 0 ? { image_config: imageConfig } : {}),
	};
}

function parseChatResponse(
	imageResponse: OpenRouterChatImageResponse,
	model: ImageModel<ImageApi>,
	output: AssistantImages,
): AssistantImages {
	if (typeof imageResponse.id === "string" && imageResponse.id.length > 0) {
		output.responseId = imageResponse.id;
	}
	if (isRecord(imageResponse.usage)) {
		output.usage = parseUsage(imageResponse.usage, model);
	}

	const choice = imageResponse.choices?.[0];
	if (!choice) {
		return fail(output, formatOpenRouterError(imageResponse.error) ?? "Provider returned no choices");
	}

	const choiceError = formatOpenRouterError(choice.error) ?? formatOpenRouterError(imageResponse.error);
	if (choiceError) {
		return fail(output, choiceError);
	}

	const finishReason = choice.finish_reason;
	if (finishReason && finishReason !== "stop" && finishReason !== "end") {
		const nativeReason = readOpenRouterNativeFinishReason(choice);
		return fail(
			output,
			nativeReason && nativeReason !== finishReason
				? `Provider finish_reason: ${finishReason} (native_finish_reason: ${nativeReason})`
				: `Provider finish_reason: ${finishReason}`,
		);
	}

	const content = choice.message?.content;
	if (typeof content === "string" && content.length > 0) {
		output.output.push({ type: "text", text: content } satisfies TextContent);
	}

	for (const image of choice.message?.images ?? []) {
		const imageUrl = typeof image.image_url === "string" ? image.image_url : image.image_url?.url;
		if (!imageUrl) continue;
		const parsed = parseDataUrl(imageUrl);
		if (parsed) output.output.push(parsed);
	}

	return output;
}

function parseUsage(rawUsage: OpenRouterRawUsage, model: ImageModel<ImageApi>): Usage {
	const promptTokens = Math.max(0, rawUsage.prompt_tokens || 0);
	const reportedCachedTokens = rawUsage.prompt_tokens_details?.cached_tokens || 0;
	const cacheWriteTokens = rawUsage.prompt_tokens_details?.cache_write_tokens || 0;
	const cacheReadTokens =
		cacheWriteTokens > 0 ? Math.max(0, reportedCachedTokens - cacheWriteTokens) : reportedCachedTokens;
	const input = Math.max(0, promptTokens - cacheReadTokens - cacheWriteTokens);
	const output = Math.max(0, rawUsage.completion_tokens || 0);
	const reportedImageTokens = rawUsage.completion_tokens_details?.image_tokens;
	const usage: Usage = {
		input,
		output,
		cacheRead: cacheReadTokens,
		cacheWrite: cacheWriteTokens,
		// completion_tokens already includes reasoning_tokens.
		reasoning: rawUsage.completion_tokens_details?.reasoning_tokens || 0,
		// Undefined, not 0, when OpenRouter omits the split: 0 would claim no image tokens.
		...(typeof reportedImageTokens === "number" ? { imageOutput: reportedImageTokens } : {}),
		totalTokens: input + output + cacheReadTokens + cacheWriteTokens,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
	calculateCost(model, usage);
	applyOpenRouterReportedCost(usage, rawUsage as OpenRouterUsageAccounting);
	return usage;
}
