import type { AssistantImages, ImageApi, ImageModel, ImagesContext, ImagesFunction, ImagesOptions } from "../types.ts";
import { formatProviderError, normalizeProviderError } from "../utils/error-body.ts";
import { sanitizeSurrogates } from "../utils/sanitize-unicode.ts";
import { isRecord, postJsonRequest } from "./json-request.ts";
import {
	failImageResult,
	parseDataUrl,
	parseOpenRouterError,
	parseOpenRouterImageUsage,
} from "./openrouter-images-shared.ts";

/** Image generation over OpenRouter's `POST /api/v1/images` endpoint. */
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
		const url = new URL("images", `${model.baseUrl.replace(/\/+$/u, "")}/`);
		const params = buildParams(model, context, options);
		// Image generation is billed per completed image, so default to no automatic retries.
		const body = await postJsonRequest("OpenRouter Images", url, model, params, {
			...options,
			maxRetries: options?.maxRetries ?? 0,
		});
		return parseResponse(body, model, output);
	} catch (error) {
		output.stopReason = options?.signal?.aborted ? "aborted" : "error";
		output.errorMessage = formatProviderError(normalizeProviderError(error));
		return output;
	}
};

function buildParams(model: ImageModel<ImageApi>, context: ImagesContext, options?: ImagesOptions) {
	const promptParts: string[] = [];
	const inputReferences: Array<{ type: "image_url"; image_url: { url: string } }> = [];
	for (const item of context.input) {
		if (item.type === "text") {
			promptParts.push(sanitizeSurrogates(item.text));
		} else {
			inputReferences.push({
				type: "image_url",
				image_url: { url: `data:${item.mimeType};base64,${item.data}` },
			});
		}
	}
	const prompt = promptParts.join("\n\n").trim();
	if (!prompt) {
		throw new Error("Image generation request requires a text prompt");
	}
	return {
		model: model.id,
		prompt,
		response_format: "b64_json" as const,
		...(options?.aspectRatio ? { aspect_ratio: options.aspectRatio } : {}),
		...(options?.size ? { resolution: options.size } : {}),
		...(inputReferences.length > 0 ? { input_references: inputReferences } : {}),
	};
}

function parseResponse(body: unknown, model: ImageModel<ImageApi>, output: AssistantImages): AssistantImages {
	if (!isRecord(body)) return failImageResult(output, "Provider returned an unexpected response");

	const usage = parseOpenRouterImageUsage(body.usage, model, { allowDirectCostWithoutByok: true });
	if (usage) output.usage = usage;

	const responseError = parseOpenRouterError(body.error);
	if (responseError) return failImageResult(output, responseError);

	if (!Array.isArray(body.data) || body.data.length === 0) {
		return failImageResult(output, "Provider returned no images");
	}

	const images: AssistantImages["output"] = [];
	for (const item of body.data) {
		if (!isRecord(item) || typeof item.b64_json !== "string" || item.b64_json.length === 0) continue;
		const dataUrl = parseDataUrl(item.b64_json);
		if (dataUrl) {
			images.push(dataUrl);
			continue;
		}
		// OpenRouter omits `media_type` when it cannot determine the format; guessing one would mislabel the image.
		const mimeType = typeof item.media_type === "string" ? item.media_type.trim() : "";
		if (!mimeType) return failImageResult(output, "Provider returned an image without a media type");
		images.push({ type: "image", mimeType, data: item.b64_json });
	}

	if (images.length === 0) {
		return failImageResult(output, "Provider returned no inline image data");
	}
	output.output = images;

	return output;
}
