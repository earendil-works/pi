import type { generateImages as generateChatImagesOpenRouterFunction } from "../../api/openrouter-chat-images.ts";
import { registerImagesApiProvider } from "../../images-api-registry.ts";
import type {
	AssistantImages,
	ImageApi,
	ImageModel,
	ImagesContext,
	ImagesFunction,
	ImagesOptions,
} from "../../types.ts";

interface OpenRouterChatImagesProviderModule {
	generateImages: typeof generateChatImagesOpenRouterFunction;
}

let openRouterChatImagesProviderModulePromise: Promise<OpenRouterChatImagesProviderModule> | undefined;

function createLazyLoadErrorImages(model: ImageModel<ImageApi>, error: unknown): AssistantImages {
	return {
		api: model.api,
		provider: model.provider,
		model: model.id,
		output: [],
		stopReason: "error",
		errorMessage: error instanceof Error ? error.message : String(error),
		timestamp: Date.now(),
	};
}

function loadOpenRouterChatImagesProviderModule(): Promise<OpenRouterChatImagesProviderModule> {
	openRouterChatImagesProviderModulePromise ||= import("../../api/openrouter-chat-images.ts").then(
		(module) => module as OpenRouterChatImagesProviderModule,
	);
	return openRouterChatImagesProviderModulePromise;
}

export const generateChatImagesOpenRouter: ImagesFunction<ImagesOptions> = async (
	model: ImageModel<ImageApi>,
	context: ImagesContext,
	options?: ImagesOptions,
) => {
	try {
		const module = await loadOpenRouterChatImagesProviderModule();
		return await module.generateImages(model, context, options);
	} catch (error) {
		return createLazyLoadErrorImages(model, error);
	}
};

export function registerBuiltInImagesApiProviders(): void {
	registerImagesApiProvider({
		api: "openrouter-chat-images",
		generateImages: generateChatImagesOpenRouter,
	});
}

registerBuiltInImagesApiProviders();
