import type { OAuthCredential } from "../auth/types.ts";
import type { ClassifierModel, ImageModel, Model, ThinkingLevelMap } from "../types.ts";
import { ownedSlice } from "../utils/text.ts";

export const DEFAULT_RADIUS_GATEWAY = "https://radius.pi.dev";

export type RadiusGatewayModel = {
	id: string;
	name: string;
	reasoning: boolean;
	thinkingLevelMap?: ThinkingLevelMap;
	input: ("text" | "image")[];
	cost: Model<"pi-messages">["cost"];
	contextWindow: number;
	maxTokens: number;
};

export type RadiusGatewayClassifierModel = {
	id: string;
	name: string;
	input: ("text" | "image")[];
	cost: ClassifierModel<"pi-decision">["cost"];
	contextWindow: number;
};

export type RadiusGatewayImageModel = {
	id: string;
	name: string;
	input: ("text" | "image")[];
	output: ("text" | "image")[];
	cost: ImageModel<"pi-image">["cost"];
};

export type RadiusGatewayConfig = {
	baseUrl: string;
	models: RadiusGatewayModel[];
	defaultModel?: string;
	decision?: RadiusGatewayClassifierModel[];
	images?: RadiusGatewayImageModel[];
};

export type RadiusOAuthCredential = OAuthCredential & {
	gatewayConfig?: RadiusGatewayConfig;
	/**
	 * Origin of the gateway that issued the tokens, e.g. `https://radius.pi.dev`. Absent in credentials from before
	 * it was recorded.
	 */
	gateway?: string;
};

function isRadiusGatewayClassifierModel(value: unknown): value is RadiusGatewayClassifierModel {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	const model = value as Partial<RadiusGatewayClassifierModel>;
	return (
		typeof model.id === "string" &&
		typeof model.name === "string" &&
		Array.isArray(model.input) &&
		typeof model.cost === "object" &&
		model.cost !== null &&
		!Array.isArray(model.cost) &&
		typeof model.contextWindow === "number"
	);
}

function sanitizeModalities(values: readonly unknown[]): ("text" | "image")[] {
	return values.filter((value): value is "text" | "image" => value === "text" || value === "image");
}

function isRadiusGatewayImageModel(value: unknown): value is RadiusGatewayImageModel {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	const model = value as Partial<RadiusGatewayImageModel>;
	return (
		typeof model.id === "string" &&
		typeof model.name === "string" &&
		Array.isArray(model.input) &&
		Array.isArray(model.output) &&
		model.output.includes("image") &&
		typeof model.cost === "object" &&
		model.cost !== null &&
		!Array.isArray(model.cost)
	);
}

function isRadiusGatewayModel(value: unknown): value is RadiusGatewayModel {
	if (!isRadiusGatewayClassifierModel(value)) return false;
	const model = value as Partial<RadiusGatewayModel>;
	return typeof model.reasoning === "boolean" && typeof model.maxTokens === "number";
}

function sanitizeRadiusGatewayConfig(config: unknown): RadiusGatewayConfig | undefined {
	if (typeof config !== "object" || config === null || Array.isArray(config)) return undefined;
	const { baseUrl, models, defaultModel, decision, images } = config as Partial<RadiusGatewayConfig>;
	if (typeof baseUrl !== "string" || !Array.isArray(models)) return undefined;
	return {
		baseUrl,
		defaultModel: typeof defaultModel === "string" ? defaultModel : undefined,
		models: models.filter(isRadiusGatewayModel).map((model) => ({ ...model })),
		...(Array.isArray(decision)
			? { decision: decision.filter(isRadiusGatewayClassifierModel).map((model) => ({ ...model })) }
			: {}),
		...(Array.isArray(images)
			? {
					images: images.filter(isRadiusGatewayImageModel).map((model) => ({
						...model,
						input: sanitizeModalities(model.input),
						output: sanitizeModalities(model.output),
					})),
				}
			: {}),
	};
}

export function normalizeRadiusGatewayUrl(value: string): string {
	const withScheme = /^https?:\/\//iu.test(value) ? value : `https://${value}`;
	return withScheme.replace(/\/+$/u, "");
}

/**
 * Throws when another gateway than `gateway` issued `credential`, so its tokens are never sent to this one. A
 * credential without a recorded gateway passes: it predates the record.
 */
export function assertRadiusCredentialGateway(credential: OAuthCredential, gateway: string): void {
	const issuer = (credential as RadiusOAuthCredential).gateway;
	const origin = new URL(gateway).origin;
	if (issuer !== undefined && issuer !== origin) {
		throw new Error(`This Radius sign-in is from ${issuer}, not ${origin}. Sign in to Radius again.`);
	}
}

export function getRadiusCredentialConfig(credential: OAuthCredential | undefined): RadiusGatewayConfig | undefined {
	return sanitizeRadiusGatewayConfig((credential as RadiusOAuthCredential | undefined)?.gatewayConfig);
}

export function getRadiusModelsFromConfig(providerId: string, config: RadiusGatewayConfig): Model<"pi-messages">[] {
	return config.models.map((model) => ({
		...model,
		api: "pi-messages",
		provider: providerId,
		baseUrl: config.baseUrl,
	}));
}

export function getRadiusClassifierModelsFromConfig(
	providerId: string,
	config: RadiusGatewayConfig,
): ClassifierModel<"pi-decision">[] {
	return (config.decision ?? []).map((model) => ({
		...model,
		type: "classifier",
		api: "pi-decision",
		provider: providerId,
		baseUrl: config.baseUrl,
	}));
}

export function getRadiusImageModelsFromConfig(
	providerId: string,
	config: RadiusGatewayConfig,
): ImageModel<"pi-image">[] {
	return (config.images ?? []).map((model) => ({
		...model,
		type: "image",
		api: "pi-image",
		provider: providerId,
		baseUrl: config.baseUrl,
	}));
}

export function getRadiusAllModelsFromConfig(
	providerId: string,
	config: RadiusGatewayConfig,
): (Model<"pi-messages"> | ClassifierModel<"pi-decision"> | ImageModel<"pi-image">)[] {
	return [
		...getRadiusModelsFromConfig(providerId, config),
		...getRadiusClassifierModelsFromConfig(providerId, config),
		...getRadiusImageModelsFromConfig(providerId, config),
	];
}

export function getRadiusModels(providerId: string, credential: OAuthCredential | undefined): Model<"pi-messages">[] {
	const config = getRadiusCredentialConfig(credential);
	return config ? getRadiusModelsFromConfig(providerId, config) : [];
}

function truncateHttpBody(body: string): string {
	const trimmed = body.trim();
	return trimmed.length > 512 ? `${ownedSlice(trimmed, 0, 512)}…` : trimmed;
}

export async function loadRadiusGatewayConfig(
	gateway: string,
	apiKey?: string,
	signal?: AbortSignal,
): Promise<RadiusGatewayConfig> {
	const headers: Record<string, string> = { accept: "application/json" };
	if (apiKey) headers.authorization = `Bearer ${apiKey}`;
	const response = await fetch(new URL("/v1/config", gateway), { headers, signal });
	if (!response.ok) {
		throw new Error(
			`Could not load Radius config from ${gateway}: ${response.status}: ${truncateHttpBody(await response.text())}`,
		);
	}
	const config = sanitizeRadiusGatewayConfig(await response.json());
	if (!config) throw new Error(`Invalid Radius config from ${gateway}`);
	return config;
}
