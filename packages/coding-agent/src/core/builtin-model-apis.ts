/**
 * pi-ai's classifier and image API implementations by API name: what a provider without its own
 * implementation for a model's api uses, as chat models use pi-ai's chat API registry.
 */

import type {
	ClassifierApi,
	ImageApi,
	KnownClassifierApi,
	KnownImageApi,
	ProviderClassifier,
	ProviderImages,
} from "@earendil-works/pi-ai";
import { cloudflareWorkersAISystemOneApi } from "@earendil-works/pi-ai/api/cloudflare-workers-ai-system-one.lazy";
import { llamaCppClassifyApi } from "@earendil-works/pi-ai/api/llama-cpp-classify.lazy";
import { openAIDecisionsApi } from "@earendil-works/pi-ai/api/openai-decisions.lazy";
import { openrouterChatImagesApi } from "@earendil-works/pi-ai/api/openrouter-chat-images.lazy";
import { openrouterImagesApi } from "@earendil-works/pi-ai/api/openrouter-images.lazy";
import { piDecisionApi } from "@earendil-works/pi-ai/api/pi-decision.lazy";
import { piImageApi } from "@earendil-works/pi-ai/api/pi-image.lazy";
import { typesafeSystemOneApi } from "@earendil-works/pi-ai/api/typesafe-system-one.lazy";

/** Every built-in classifier API. The implementations load their code on first use. */
export const BUILTIN_CLASSIFIER_APIS: ReadonlyMap<ClassifierApi, ProviderClassifier> = new Map(
	Object.entries({
		"typesafe-system-one": typesafeSystemOneApi(),
		"cloudflare-workers-ai-system-one": cloudflareWorkersAISystemOneApi(),
		"llama-cpp-classify": llamaCppClassifyApi(),
		"openai-decisions": openAIDecisionsApi(),
		"pi-decision": piDecisionApi(),
	} satisfies Record<KnownClassifierApi, ProviderClassifier>),
);

/** Every built-in image API. The implementations load their code on first use. */
export const BUILTIN_IMAGE_APIS: ReadonlyMap<ImageApi, ProviderImages> = new Map(
	Object.entries({
		"openrouter-chat-images": openrouterChatImagesApi(),
		"openrouter-images": openrouterImagesApi(),
		"pi-image": piImageApi(),
	} satisfies Record<KnownImageApi, ProviderImages>),
);
