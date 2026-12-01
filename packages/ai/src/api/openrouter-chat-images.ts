import type {
	AssistantImages,
	ImageApi,
	ImageModel,
	ImagesContext,
	ImagesFunction,
	ImagesOptions,
	TextContent,
} from "../types.ts";
import { formatProviderError, normalizeProviderError } from "../utils/error-body.ts";
import { readOpenRouterNativeFinishReason } from "../utils/openrouter-finish-reason.ts";
import { sanitizeSurrogates } from "../utils/sanitize-unicode.ts";
import { isRecord, postJsonRequest } from "./json-request.ts";
import {
	failImageResult,
	parseDataUrl,
	parseOpenRouterError,
	parseOpenRouterImageUsage,
} from "./openrouter-images-shared.ts";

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
		return parseChatResponse(body, model, output);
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

function parseChatResponse(body: unknown, model: ImageModel<ImageApi>, output: AssistantImages): AssistantImages {
	if (!isRecord(body)) return failImageResult(output, "Provider returned an unexpected response");

	if (typeof body.id === "string" && body.id.length > 0) {
		output.responseId = body.id;
	}
	const usage = parseOpenRouterImageUsage(body.usage, model);
	if (usage) output.usage = usage;

	const choice = Array.isArray(body.choices) && isRecord(body.choices[0]) ? body.choices[0] : undefined;
	if (!choice) {
		return failImageResult(output, parseOpenRouterError(body.error) ?? "Provider returned no choices");
	}

	const choiceError = parseOpenRouterError(choice.error) ?? parseOpenRouterError(body.error);
	if (choiceError) {
		return failImageResult(output, choiceError);
	}

	const finishReason = typeof choice.finish_reason === "string" ? choice.finish_reason : undefined;
	if (finishReason && finishReason !== "stop" && finishReason !== "end") {
		const nativeReason = readOpenRouterNativeFinishReason(choice);
		return failImageResult(
			output,
			nativeReason && nativeReason !== finishReason
				? `Provider finish_reason: ${finishReason} (native_finish_reason: ${nativeReason})`
				: `Provider finish_reason: ${finishReason}`,
		);
	}

	const message = isRecord(choice.message) ? choice.message : undefined;
	if (typeof message?.content === "string" && message.content.length > 0) {
		output.output.push({ type: "text", text: message.content } satisfies TextContent);
	}

	if (Array.isArray(message?.images)) {
		for (const image of message.images) {
			if (!isRecord(image)) continue;
			const imageUrl =
				typeof image.image_url === "string"
					? image.image_url
					: isRecord(image.image_url) && typeof image.image_url.url === "string"
						? image.image_url.url
						: undefined;
			if (!imageUrl) continue;
			const parsed = parseDataUrl(imageUrl);
			if (parsed) output.output.push(parsed);
		}
	}

	return output;
}
