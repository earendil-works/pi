import { piDecisionApi } from "../api/pi-decision.lazy.ts";
import { piImageApi } from "../api/pi-image.lazy.ts";
import { piMessagesApi } from "../api/pi-messages.lazy.ts";
import { envApiKeyAuth, lazyOAuth } from "../auth/helpers.ts";
import { loadRadiusOAuth } from "../auth/oauth/load.ts";
import type { Provider } from "../models.ts";
import type { ClassifierModel, ImageModel, Model } from "../types.ts";
import { isModelType } from "../utils/model-operations.ts";
import { ModelsError } from "../utils/models-error.ts";
import { RADIUS_CLASSIFIER_MODELS, RADIUS_IMAGE_MODELS, RADIUS_MODELS } from "./radius.models.ts";
import {
	assertRadiusCredentialGateway,
	DEFAULT_RADIUS_GATEWAY,
	getRadiusAllModelsFromConfig,
	getRadiusModels,
	loadRadiusGatewayConfig,
	normalizeRadiusGatewayUrl,
} from "./radius-config.ts";

export interface RadiusProviderOptions {
	id?: string;
	name?: string;
	gateway?: string;
}

type RadiusModel = Model<"pi-messages"> | ClassifierModel<"pi-decision"> | ImageModel<"pi-image">;

/** Radius gateway provider with a persisted, dynamically refreshed catalog. */
export function radiusProvider(options: RadiusProviderOptions = {}): Provider<"pi-messages"> {
	const id = options.id ?? "radius";
	const name = options.name ?? "Radius";
	const gateway = normalizeRadiusGatewayUrl(options.gateway ?? DEFAULT_RADIUS_GATEWAY);
	// A catalog names the gateway that served it, so another gateway's models (and their `baseUrl`) never get this
	// gateway's bearer. One without (cached before it was recorded, by any gateway) is discarded and fetched again.
	const origin = new URL(gateway).origin;
	const baselineModels: RadiusModel[] =
		gateway === normalizeRadiusGatewayUrl(DEFAULT_RADIUS_GATEWAY)
			? [
					...(Object.values(RADIUS_MODELS) as Model<"pi-messages">[]),
					...(Object.values(RADIUS_CLASSIFIER_MODELS) as ClassifierModel<"pi-decision">[]),
					...(Object.values(RADIUS_IMAGE_MODELS) as ImageModel<"pi-image">[]),
				].map((model) => ({ ...model, provider: id }))
			: [];
	// Gateway catalog for this account. Radius org owners can disable models, so once known it replaces
	// the shipped baseline instead of overlaying it. The baseline only covers the time before any catalog exists.
	let dynamicModels: RadiusModel[] | undefined;
	const streams = piMessagesApi();
	const classifiers = piDecisionApi();
	const images = piImageApi();

	return {
		id,
		name,
		auth: {
			apiKey: envApiKeyAuth("Radius API key", ["RADIUS_API_KEY"]),
			oauth: lazyOAuth({ name, load: () => loadRadiusOAuth({ name, gateway }) }),
		},
		getModels: () =>
			(dynamicModels ?? baselineModels).filter((model): model is Model<"pi-messages"> => isModelType(model, "chat")),
		getAllModels: () => dynamicModels ?? baselineModels,
		refreshModels: async (context) => {
			const stored = context.stored?.source === origin ? context.stored : undefined;
			if (stored) {
				const restored = stored.models.filter(
					(model): model is RadiusModel =>
						model.provider === id &&
						(isModelType(model, "chat") || isModelType(model, "classifier") || isModelType(model, "image")),
				);
				if (
					!(await context.publish({
						update: () => {
							dynamicModels = restored;
						},
					}))
				) {
					return;
				}
			}

			// Import catalogs cached by the pre-ModelsStore Radius implementation.
			if (!stored && context.credential?.type === "oauth" && context.credential.gateway === origin) {
				const legacy = getRadiusModels(id, context.credential);
				if (legacy.length > 0) {
					if (
						!(await context.publish({
							persist: { models: legacy, checkedAt: Date.now(), source: origin },
							update: () => {
								dynamicModels = legacy;
							},
						}))
					) {
						return;
					}
				}
			}

			if (!context.allowNetwork || context.signal.aborted) return;
			if (context.credential?.type === "oauth") {
				try {
					assertRadiusCredentialGateway(context.credential, gateway);
				} catch (error) {
					throw new ModelsError("oauth", `Model refresh failed for ${id}`, { cause: error });
				}
			}
			const apiKey = context.credential?.type === "oauth" ? context.credential.access : context.credential?.key;
			const config = await loadRadiusGatewayConfig(gateway, apiKey, context.signal);
			if (context.signal.aborted) return;
			const refreshed = getRadiusAllModelsFromConfig(id, config);
			await context.publish({
				persist: { models: refreshed, checkedAt: Date.now(), source: origin },
				update: () => {
					dynamicModels = refreshed;
				},
			});
		},
		stream: (model, context, streamOptions) => streams.stream(model, context, streamOptions),
		streamSimple: (model, context, streamOptions) => streams.streamSimple(model, context, streamOptions),
		classify: (model, context, classifyOptions) => classifiers.classify(model, context, classifyOptions),
		generateImages: (model, context, imageOptions) => images.generateImages(model, context, imageOptions),
	};
}
