import {
	type AnyModel,
	type Api,
	type ApiKeyAuth,
	type AssistantMessageEventStream,
	type AuthContext,
	type AuthInteraction,
	type AuthResult,
	type ClassifierApi,
	type ClassifierModel,
	type Credential,
	type ImageApi,
	type ImageModel,
	isModelType,
	lazyStream,
	type Model,
	type ModelAuth,
	type ModelType,
	type OAuthAuth,
	type OAuthCredentials,
	type OAuthLoginCallbacks,
	type Provider,
	type ProviderClassifier,
	type ProviderHeaders,
	type ProviderImages,
	type RefreshModelsContext,
	type SimpleStreamOptions,
	type StreamOptions,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import { getApiProvider, getClassifierApiProvider, getImagesApiProvider } from "@earendil-works/pi-ai/compat";
import { classifierErrorResult, imageErrorResult } from "@earendil-works/pi-ai/utils/model-operations";
import type {
	ModelConfig,
	ModelsJsonClassifierModelOverride,
	ModelsJsonImageModelOverride,
	ModelsJsonModel,
	ModelsJsonModelOverride,
	ModelsJsonProvider,
} from "./model-config.ts";
import {
	clearConfigValueCache,
	getConfigValueEnvVarNames,
	isCommandConfigValue,
	isConfigValueConfigured,
	resolveConfigValueOrThrow,
	resolveHeadersOrThrow,
} from "./resolve-config-value.ts";

export interface ExtensionOAuthConfig {
	name: string;
	/** Whether access through this auth method is backed by a provider subscription. */
	isSubscription?: boolean;
	/** @deprecated Retained for extension source compatibility; ignored by canonical auth flows. */
	usesCallbackServer?: boolean;
	login(callbacks: OAuthLoginCallbacks): Promise<OAuthCredentials>;
	refreshToken(credentials: OAuthCredentials, signal: AbortSignal): Promise<OAuthCredentials>;
	getApiKey(credentials: OAuthCredentials): string;
	modifyModels?(models: Model<Api>[], credentials: OAuthCredentials): Model<Api>[];
}

interface ProviderModelConfigBase {
	/** Model ID. */
	id: string;
	/** Display name. */
	name: string;
	/** API type override for this model. */
	api?: string;
	/** API endpoint URL override for this model. */
	baseUrl?: string;
	/** Supported input types. */
	input: ("text" | "image")[];
	/** Provider input limits and cache-safe image preprocessing metadata. */
	inputLimits?: AnyModel["inputLimits"];
	/** Per-million-token cost rates and optional request-wide input pricing tiers. */
	cost: AnyModel["cost"];
	/** Custom headers for this model. */
	headers?: Record<string, string>;
	/**
	 * Place among similar matches in model lists and fuzzy lookups, on one scale across all providers.
	 * Lower sorts first; unset is 0.
	 */
	rank?: number;
	/** Short note that model lists show next to the model and search. */
	label?: string;
}

/** Chat model configuration. Omitted `type` is normalized to `"chat"`. */
export interface ProviderChatModelConfig extends ProviderModelConfigBase {
	type?: "chat";
	api?: Api;
	/** Whether the model supports extended thinking. */
	reasoning: boolean;
	/** Maps pi thinking levels to provider/model-specific values; null marks a level unsupported. */
	thinkingLevelMap?: Model<Api>["thinkingLevelMap"];
	/** Best-effort prompt cache lifetime in seconds per retention tier. Unset disables cache warming. */
	promptCache?: Model<Api>["promptCache"];
	/** Maximum context window size in tokens. */
	contextWindow: number;
	/** Maximum output tokens. */
	maxTokens: number;
	samplingParams?: Model<Api>["samplingParams"];
	samplingParamsByThinkingLevel?: Model<Api>["samplingParamsByThinkingLevel"];
	/** OpenAI compatibility settings. */
	compat?: Model<Api>["compat"];
}

/** Image-generation model configuration. */
export interface ProviderImageModelConfig extends ProviderModelConfigBase {
	type: "image";
	api?: ImageApi;
	output: ("text" | "image")[];
}

/** Structured classifier model configuration. */
export interface ProviderClassifierModelConfig extends ProviderModelConfigBase {
	type: "classifier";
	api?: ClassifierApi;
	contextWindow: number;
	compat?: ClassifierModel<ClassifierApi>["compat"];
}

/** Configuration for a model within a provider. */
export type ProviderModelConfig = ProviderChatModelConfig | ProviderImageModelConfig | ProviderClassifierModelConfig;

/** Input type for the extension registerProvider API. */
export interface ProviderConfigInput {
	name?: string;
	baseUrl?: string;
	apiKey?: string;
	api?: Api;
	streamSimple?: (
		model: Model<Api>,
		context: TranscriptContext,
		options?: SimpleStreamOptions,
	) => AssistantMessageEventStream;
	images?: Partial<Record<ImageApi, ProviderImages>>;
	classifiers?: Partial<Record<ClassifierApi, ProviderClassifier>>;
	headers?: Record<string, string>;
	authHeader?: boolean;
	oauth?: ExtensionOAuthConfig;
	models?: ProviderModelConfig[];
	refreshModels?(context: RefreshModelsContext): Promise<ProviderModelConfig[]>;
	getDefaultModelId?(): string | undefined;
}

/** Whether and how a provider has auth. `configured: false` with `source: "stored"` is a stored credential that does not resolve. */
export type AuthStatus = {
	configured: boolean;
	source?: "stored" | "runtime" | "environment" | "fallback" | "models_json_key" | "models_json_command";
	label?: string;
};

export const clearApiKeyCache = clearConfigValueCache;

function getAllProviderModels(provider: Provider | undefined): readonly AnyModel[] {
	return provider ? (provider.getAllModels?.() ?? provider.getModels()) : [];
}

function mergeCompat(
	base: Model<Api>["compat"],
	override: Model<Api>["compat"] | ModelsJsonProvider["compat"],
): Model<Api>["compat"] {
	if (!override) return base;
	const merged = { ...base, ...override } as NonNullable<Model<Api>["compat"]>;
	const baseNested = base as Record<string, unknown> | undefined;
	const overrideNested = override as Record<string, unknown>;
	const mergedNested = merged as Record<string, unknown>;
	for (const key of ["openRouterRouting", "vercelGatewayRouting", "chatTemplateKwargs", "chatTemplateArgs"] as const) {
		const baseValue = baseNested?.[key];
		const overrideValue = overrideNested[key];
		if (
			(typeof baseValue === "object" && baseValue !== null) ||
			(typeof overrideValue === "object" && overrideValue !== null)
		) {
			mergedNested[key] = { ...(baseValue as object | undefined), ...(overrideValue as object | undefined) };
		}
	}
	return merged;
}

function mergeInputLimits(
	base: Model<Api>["inputLimits"],
	override: ModelsJsonModelOverride["inputLimits"],
): Model<Api>["inputLimits"] {
	if (!override) return base;
	return {
		...base,
		...override,
		images: override.images
			? {
					...base?.images,
					...override.images,
					resize: override.images.resize
						? { ...base?.images?.resize, ...override.images.resize }
						: base?.images?.resize,
				}
			: base?.images,
	};
}

function mergeSamplingParamsByThinkingLevel(
	base: Model<Api>["samplingParamsByThinkingLevel"],
	override: Model<Api>["samplingParamsByThinkingLevel"],
): Model<Api>["samplingParamsByThinkingLevel"] {
	if (!override) return base;
	const merged = { ...base };
	for (const level of ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const) {
		const params = override[level];
		if (params) merged[level] = { ...base?.[level], ...params };
	}
	return merged;
}

/**
 * Applies the override for `model` from the map of its type: `modelOverrides` for chat models,
 * `imageModelOverrides` and `classifierModelOverrides` for the others.
 */
function applyModelOverrides(model: AnyModel, config: ModelsJsonProvider | undefined): AnyModel {
	if (isModelType(model, "image")) {
		const override = config?.imageModelOverrides?.[model.id];
		return override ? applyImageModelOverride(model, override) : model;
	}
	if (isModelType(model, "classifier")) {
		const override = config?.classifierModelOverrides?.[model.id];
		return override ? applyClassifierModelOverride(model, override) : model;
	}
	const override = config?.modelOverrides?.[model.id];
	return override && isModelType(model, "chat") ? applyModelOverride(model, override) : model;
}

/** The override fields every model type has. Object fields merge with the model's value field by field. */
function sharedOverride(
	model: AnyModel,
	override: ModelsJsonModelOverride | ModelsJsonImageModelOverride | ModelsJsonClassifierModelOverride,
): Pick<AnyModel, "name" | "input" | "inputLimits" | "cost"> {
	return {
		name: override.name ?? model.name,
		input: (override.input as ("text" | "image")[] | undefined) ?? model.input,
		inputLimits: mergeInputLimits(model.inputLimits, override.inputLimits),
		cost: override.cost
			? {
					input: override.cost.input ?? model.cost.input,
					output: override.cost.output ?? model.cost.output,
					cacheRead: override.cost.cacheRead ?? model.cost.cacheRead,
					cacheWrite: override.cost.cacheWrite ?? model.cost.cacheWrite,
					imageOutput: override.cost.imageOutput ?? model.cost.imageOutput,
					tiers: override.cost.tiers ?? model.cost.tiers,
				}
			: model.cost,
	};
}

function applyImageModelOverride(
	model: ImageModel<ImageApi>,
	override: ModelsJsonImageModelOverride,
): ImageModel<ImageApi> {
	return { ...model, ...sharedOverride(model, override), output: override.output ?? model.output };
}

function applyClassifierModelOverride(
	model: ClassifierModel<ClassifierApi>,
	override: ModelsJsonClassifierModelOverride,
): ClassifierModel<ClassifierApi> {
	return {
		...model,
		...sharedOverride(model, override),
		contextWindow: override.contextWindow ?? model.contextWindow,
		compat: override.compat ? { ...model.compat, ...override.compat } : model.compat,
	};
}

function applyModelOverride(model: Model<Api>, override: ModelsJsonModelOverride): Model<Api> {
	return {
		...model,
		...sharedOverride(model, override),
		reasoning: override.reasoning ?? model.reasoning,
		thinkingLevelMap: override.thinkingLevelMap
			? { ...model.thinkingLevelMap, ...override.thinkingLevelMap }
			: model.thinkingLevelMap,
		promptCache: override.promptCache ? { ...model.promptCache, ...override.promptCache } : model.promptCache,
		contextWindow: override.contextWindow ?? model.contextWindow,
		maxTokens: override.maxTokens ?? model.maxTokens,
		samplingParams: override.samplingParams
			? { ...model.samplingParams, ...override.samplingParams }
			: model.samplingParams,
		samplingParamsByThinkingLevel: mergeSamplingParamsByThinkingLevel(
			model.samplingParamsByThinkingLevel,
			override.samplingParamsByThinkingLevel,
		),
		compat: mergeCompat(model.compat, override.compat),
	};
}

/** Builds the model a models entry declares. `models` are the provider's models so far, for defaults. */
function modelFromJson(
	providerId: string,
	definition: ModelsJsonModel,
	providerConfig: ModelsJsonProvider,
	models: readonly AnyModel[],
	extension: ProviderConfigInput | undefined,
): AnyModel {
	if (definition.type === "image" || definition.type === "classifier") {
		return nonChatModelFromJson(providerId, definition, providerConfig, models, extension);
	}
	const defaults = findModelDefaults(models, "chat", definition.id, definition.api ?? providerConfig.api);
	const api = definition.api ?? providerConfig.api ?? defaults?.api;
	if (!api) {
		throw new Error(
			`Provider ${providerId}, model ${definition.id}: no "api" specified. Set at provider or model level.`,
		);
	}
	checkApiType(providerId, definition.id, "chat", api, extension);
	const baseUrl = definition.baseUrl ?? providerConfig.baseUrl ?? defaults?.baseUrl;
	if (!baseUrl) throw new Error(`Provider ${providerId}: "baseUrl" is required when defining custom models.`);
	if (definition.contextWindow !== undefined && definition.contextWindow <= 0) {
		throw new Error(`Provider ${providerId}, model ${definition.id}: invalid contextWindow`);
	}
	if (definition.maxTokens !== undefined && definition.maxTokens <= 0) {
		throw new Error(`Provider ${providerId}, model ${definition.id}: invalid maxTokens`);
	}
	return {
		...sharedDefinitionFields(providerId, definition, baseUrl),
		api: api as Api,
		reasoning: definition.reasoning ?? false,
		thinkingLevelMap: definition.thinkingLevelMap,
		promptCache: definition.promptCache,
		contextWindow: definition.contextWindow ?? 128000,
		maxTokens: definition.maxTokens ?? 16384,
		samplingParams: definition.samplingParams,
		samplingParamsByThinkingLevel: definition.samplingParamsByThinkingLevel,
		compat: mergeCompat(providerConfig.compat, definition.compat),
	};
}

/**
 * Builds an image or classifier model. Its api and baseUrl come from the entry or provider config, or from
 * the model of the same type and ID it replaces; never from another model, which a catalog refresh may drop.
 */
function nonChatModelFromJson(
	providerId: string,
	definition: Extract<ModelsJsonModel, { type: "image" | "classifier" }>,
	providerConfig: ModelsJsonProvider,
	models: readonly AnyModel[],
	extension: ProviderConfigInput | undefined,
): AnyModel {
	const replaced = models.find((model) => isModelType(model, definition.type) && model.id === definition.id);
	const api = definition.api ?? replaced?.api;
	if (!api) {
		throw new Error(
			`Provider ${providerId}, model ${definition.id}: no "api" specified. Set it on the ${definition.type} model.`,
		);
	}
	checkApiType(providerId, definition.id, definition.type, api, extension);
	const baseUrl = definition.baseUrl ?? providerConfig.baseUrl ?? replaced?.baseUrl;
	if (!baseUrl) {
		throw new Error(
			`Provider ${providerId}, model ${definition.id}: no "baseUrl" specified. Set it on the model or the provider.`,
		);
	}
	const shared = sharedDefinitionFields(providerId, definition, baseUrl);
	if (definition.type === "image") {
		return {
			...shared,
			type: "image",
			api: api as ImageApi,
			output: definition.output ?? ["image"],
		} satisfies ImageModel<ImageApi>;
	}
	const providerCompat = systemOneCompat(providerConfig.compat);
	return {
		...shared,
		type: "classifier",
		api: api as ClassifierApi,
		contextWindow: definition.contextWindow,
		...((providerCompat || definition.compat) && { compat: { ...providerCompat, ...definition.compat } }),
	} satisfies ClassifierModel<ClassifierApi>;
}

function sharedDefinitionFields(providerId: string, definition: ModelsJsonModel, baseUrl: string) {
	return {
		id: definition.id,
		name: definition.name ?? definition.id,
		provider: providerId,
		baseUrl,
		input: (definition.input ?? ["text"]) as ("text" | "image")[],
		inputLimits: definition.inputLimits,
		cost: definition.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		headers: undefined,
	};
}

/** The System One fields of a provider's compat, the only ones classifier models read; undefined without any. */
function systemOneCompat(compat: ModelsJsonProvider["compat"]): ClassifierModel<ClassifierApi>["compat"] {
	// ProviderCompat is the union of every API's compat; these two fields are System One's.
	const { imageInput, sendImageOptInHeader } = (compat ?? {}) as NonNullable<ClassifierModel<ClassifierApi>["compat"]>;
	if (imageInput === undefined && sendImageOptInHeader === undefined) return undefined;
	return {
		...(imageInput !== undefined && { imageInput }),
		...(sendImageOptInHeader !== undefined && { sendImageOptInHeader }),
	};
}

/**
 * Rejects a model whose api is a built-in API of another model type, unless the extension implements it
 * for this type: `{ "type": "image", "api": "typesafe-system-one" }` could never generate an image.
 */
function checkApiType(
	providerId: string,
	modelId: string,
	type: ModelType,
	api: string,
	extension: ProviderConfigInput | undefined,
): void {
	const implementsFor = (candidate: ModelType) =>
		candidate === "chat"
			? getApiProvider(api) !== undefined || (extension?.streamSimple !== undefined && extension.api === api)
			: candidate === "image"
				? getImagesApiProvider(api) !== undefined || extension?.images?.[api] !== undefined
				: getClassifierApiProvider(api) !== undefined || extension?.classifiers?.[api] !== undefined;
	if (implementsFor(type)) return;
	const otherType = (["chat", "image", "classifier"] as const).find(
		(candidate) => candidate !== type && implementsFor(candidate),
	);
	if (!otherType) return;
	throw new Error(
		`Provider ${providerId}, model ${modelId}: "${api}" is ${otherType === "image" ? "an image" : `a ${otherType}`} API. ${otherType === "chat" ? 'Remove "type" or set it to "chat"' : `Set "type": "${otherType}"`}.`,
	);
}

/** The provider model a new definition takes missing fields from: same type and ID, else same api, else any. */
function findModelDefaults(
	models: readonly AnyModel[],
	type: ModelType,
	modelId: string,
	api: string | undefined,
): AnyModel | undefined {
	const candidates = models.filter((model) => isModelType(model, type));
	return (
		candidates.find((model) => model.id === modelId) ??
		(api ? candidates.find((model) => model.api === api) : undefined) ??
		(type === "chat" ? candidates.find((model) => model.api === "openai-completions") : undefined) ??
		candidates[0]
	);
}

function extensionModelFromDefinition(
	providerId: string,
	models: readonly AnyModel[],
	config: ProviderConfigInput,
	definition: ProviderModelConfig,
): AnyModel {
	const type = definition.type ?? "chat";
	const defaults = findModelDefaults(models, type, definition.id, definition.api);
	const api = definition.api ?? (type === "chat" ? config.api : undefined) ?? defaults?.api;
	if (!api) {
		throw new Error(
			`Provider ${providerId}, model ${definition.id}: no "api" specified. Set it at model level${type === "chat" ? " or provider level" : ""}.`,
		);
	}
	checkApiType(providerId, definition.id, type, api, config);
	const baseUrl = definition.baseUrl ?? config.baseUrl ?? defaults?.baseUrl;
	if (!baseUrl) throw new Error(`Provider ${providerId}: "baseUrl" is required when defining custom models.`);
	if (definition.type === "image") {
		return { ...definition, api: api as ImageApi, provider: providerId, baseUrl, headers: undefined };
	}
	if (definition.type === "classifier") {
		return { ...definition, api: api as ClassifierApi, provider: providerId, baseUrl, headers: undefined };
	}
	return { ...definition, api: api as Api, provider: providerId, baseUrl, headers: undefined };
}

function applyModelsJson(
	providerId: string,
	baseModels: readonly AnyModel[],
	config: ModelsJsonProvider | undefined,
	extension: ProviderConfigInput | undefined,
): AnyModel[] {
	if (!config) return [...baseModels];
	if (config.oauth && !config.baseUrl) {
		throw new Error(`Provider ${providerId}: "baseUrl" is required when "oauth" is set.`);
	}
	const hasOverrides = [config.modelOverrides, config.imageModelOverrides, config.classifierModelOverrides].some(
		(overrides) => overrides && Object.keys(overrides).length > 0,
	);
	if (
		!config.models?.length &&
		!config.baseUrl &&
		!config.headers &&
		!config.compat &&
		!hasOverrides &&
		!config.apiKey &&
		!config.oauth &&
		config.authHeader === undefined
	) {
		throw new Error(
			`Provider ${providerId}: must specify "baseUrl", "headers", "compat", "modelOverrides", "imageModelOverrides", "classifierModelOverrides", or "models".`,
		);
	}

	// Classifier APIs read their own compat fields, such as how a System One service takes images.
	const classifierCompat = systemOneCompat(config.compat);
	const models: AnyModel[] = baseModels.map((model) => {
		const baseUrl = config.oauth === "radius" ? model.baseUrl : (config.baseUrl ?? model.baseUrl);
		if (isModelType(model, "chat")) return { ...model, baseUrl, compat: mergeCompat(model.compat, config.compat) };
		if (isModelType(model, "classifier") && classifierCompat) {
			return { ...model, baseUrl, compat: { ...model.compat, ...classifierCompat } };
		}
		return { ...model, baseUrl };
	});
	for (const definition of config.models ?? []) {
		const type = definition.type ?? "chat";
		const existingIndex = models.findIndex((model) => isModelType(model, type) && model.id === definition.id);
		const model = modelFromJson(providerId, definition, config, models, extension);
		if (existingIndex >= 0) models[existingIndex] = model;
		else models.push(model);
	}
	return models;
}

function applyExtension(
	providerId: string,
	models: readonly AnyModel[],
	config: ProviderConfigInput | undefined,
): AnyModel[] {
	if (!config) return [...models];
	if (!config.models) {
		return config.baseUrl ? models.map((model) => ({ ...model, baseUrl: config.baseUrl! })) : [...models];
	}
	return config.models.map((definition) => extensionModelFromDefinition(providerId, models, config, definition));
}

function adaptOAuth(config: ExtensionOAuthConfig): OAuthAuth {
	return {
		name: config.name,
		isSubscription: config.isSubscription,
		login: async (callbacks) => {
			const credential = await config.login({
				onAuth: (info) => callbacks.notify({ type: "auth_url", ...info }),
				onDeviceCode: (info) => callbacks.notify({ type: "device_code", ...info }),
				onPrompt: (prompt) => callbacks.prompt({ type: "text", ...prompt }),
				onProgress: (message) => callbacks.notify({ type: "progress", message }),
				onManualCodeInput: () => callbacks.prompt({ type: "manual_code", message: "Paste the authorization code" }),
				onSelect: (prompt) => callbacks.prompt({ type: "select", ...prompt }),
				signal: callbacks.signal,
			});
			return { ...credential, type: "oauth" };
		},
		refresh: async (credential, signal) => ({ ...(await config.refreshToken(credential, signal)), type: "oauth" }),
		toAuth: async (credential) => ({ apiKey: config.getApiKey(credential) }),
	};
}

function withConfiguredAuth(
	auth: ModelAuth,
	headers: Record<string, string> | undefined,
	authHeader: boolean,
): ModelAuth {
	let mergedHeaders: ProviderHeaders | undefined =
		auth.headers || headers ? { ...auth.headers, ...headers } : undefined;
	if (authHeader) {
		if (!auth.apiKey) throw new Error("authHeader requires a resolved API key");
		mergedHeaders = { ...mergedHeaders, Authorization: `Bearer ${auth.apiKey}` };
	}
	return { ...auth, headers: mergedHeaders };
}

function configuredApiKey(
	config: ModelsJsonProvider | undefined,
	extension: ProviderConfigInput | undefined,
): string | undefined {
	return extension?.apiKey ?? config?.apiKey;
}

function configuredHeaders(
	config: ModelsJsonProvider | undefined,
	extension: ProviderConfigInput | undefined,
): Record<string, string> | undefined {
	if (!config?.headers && !extension?.headers) return undefined;
	return { ...config?.headers, ...extension?.headers };
}

async function configContextEnv(
	values: readonly string[],
	ctx: AuthContext,
	explicit?: Record<string, string>,
): Promise<Record<string, string> | undefined> {
	const env = { ...explicit };
	for (const name of new Set(values.flatMap(getConfigValueEnvVarNames))) {
		if (env[name] !== undefined) continue;
		const value = await ctx.env(name);
		if (value !== undefined) env[name] = value;
	}
	return Object.keys(env).length > 0 ? env : undefined;
}

function composeApiKeyAuth(
	providerId: string,
	base: Provider | undefined,
	config: ModelsJsonProvider | undefined,
	extension: ProviderConfigInput | undefined,
): ApiKeyAuth | undefined {
	const inherited = base?.auth.apiKey;
	const rawKey = configuredApiKey(config, extension);
	const oauth = extension?.oauth ?? base?.auth.oauth;
	// OAuth-only providers get no fabricated API-key login method.
	if (!inherited && rawKey === undefined && oauth) return undefined;
	const rawHeaders = configuredHeaders(config, extension);
	const authHeader = extension?.authHeader ?? config?.authHeader ?? false;
	return {
		name: inherited?.name ?? "API key",
		isSubscription: inherited?.isSubscription,
		login:
			inherited?.login ??
			(async (interaction: AuthInteraction) => ({
				type: "api_key",
				key: await interaction.prompt({ type: "secret", message: "Enter API key" }),
			})),
		check: async (input) => {
			if (input.credential) {
				if (inherited?.check) return inherited.check(input);
				if (input.credential.key) return { type: "api_key", source: "stored credential" };
				const resolved = await inherited?.resolve(input);
				return resolved ? { type: "api_key", source: resolved.source } : undefined;
			}
			if (rawKey !== undefined) {
				if (isCommandConfigValue(rawKey)) return { type: "api_key", source: "configured API key" };
				const envNames = getConfigValueEnvVarNames(rawKey);
				for (const name of envNames) {
					if ((await input.ctx.env(name)) === undefined) return undefined;
				}
				return { type: "api_key", source: "configured API key" };
			}
			if (inherited?.check) return inherited.check(input);
			const resolved = await inherited?.resolve(input);
			return resolved ? { type: "api_key", source: resolved.source } : undefined;
		},
		resolve: async (input) => {
			let result: AuthResult | undefined;
			if (input.credential) {
				result = inherited
					? await inherited.resolve(input)
					: input.credential.key
						? { auth: { apiKey: input.credential.key }, env: input.credential.env, source: "stored credential" }
						: undefined;
			} else if (rawKey !== undefined) {
				const env = await configContextEnv([rawKey], input.ctx);
				const key = resolveConfigValueOrThrow(rawKey, `API key for provider "${providerId}"`, env);
				result = inherited
					? await inherited.resolve({ ...input, credential: { type: "api_key", key } })
					: { auth: { apiKey: key }, source: "configured API key" };
			} else {
				result = await inherited?.resolve(input);
			}
			if (!result) return undefined;
			const explicitEnv = { ...(input.credential?.env ?? {}), ...(result.env ?? {}) };
			const headerEnv = await configContextEnv(Object.values(rawHeaders ?? {}), input.ctx, explicitEnv);
			const headers = resolveHeadersOrThrow(rawHeaders, `provider "${providerId}"`, headerEnv);
			return { ...result, auth: withConfiguredAuth(result.auth, headers, authHeader) };
		},
	};
}

function composeOAuthAuth(
	providerId: string,
	base: Provider | undefined,
	config: ModelsJsonProvider | undefined,
	extension: ProviderConfigInput | undefined,
): OAuthAuth | undefined {
	const oauth = extension?.oauth ? adaptOAuth(extension.oauth) : base?.auth.oauth;
	if (!oauth) return undefined;
	const rawHeaders = configuredHeaders(config, extension);
	const authHeader = extension?.authHeader ?? config?.authHeader ?? false;
	return {
		...oauth,
		toAuth: async (credential) => {
			const auth = await oauth.toAuth(credential);
			const env = credential.env;
			const headers = resolveHeadersOrThrow(
				rawHeaders,
				`provider "${providerId}"`,
				typeof env === "object" && env !== null ? (env as Record<string, string>) : undefined,
			);
			return withConfiguredAuth(auth, headers, authHeader);
		},
	};
}

function rawModelHeaders(
	model: AnyModel,
	config: ModelsJsonProvider | undefined,
	extension: ProviderConfigInput | undefined,
): Record<string, string> | undefined {
	// Definitions are matched by type and id, so a chat and a classifier model with the same id do not
	// share headers; the last definition of a model is the one that builds it. Override headers apply
	// last, as override metadata does.
	const type = model.type ?? "chat";
	const definition = config?.models?.findLast((entry) => (entry.type ?? "chat") === type && entry.id === model.id);
	const extensionModel = extension?.models?.findLast(
		(entry) => (entry.type ?? "chat") === type && entry.id === model.id,
	);
	const overrides =
		type === "image"
			? config?.imageModelOverrides
			: type === "classifier"
				? config?.classifierModelOverrides
				: config?.modelOverrides;
	const headers = {
		...definition?.headers,
		...extensionModel?.headers,
		...overrides?.[model.id]?.headers,
	};
	return Object.keys(headers).length > 0 ? headers : undefined;
}

export function validateExtensionProvider(
	providerId: string,
	base: Provider | undefined,
	modelsConfig: ModelsJsonProvider | undefined,
	extension: ProviderConfigInput,
): void {
	if (extension.streamSimple && !extension.api) {
		throw new Error(`Provider ${providerId}: "api" is required when registering streamSimple.`);
	}
	applyExtension(
		providerId,
		applyModelsJson(providerId, getAllProviderModels(base), modelsConfig, extension),
		extension,
	);
}

/** Compose built-in, models.json, and extension layers without reading credentials. */
export function composeModelProvider(
	providerId: string,
	base: Provider | undefined,
	modelConfig: ModelConfig,
	extension: ProviderConfigInput | undefined,
): Provider {
	const config = modelConfig.getProvider(providerId);
	let extensionOAuthCredential: OAuthCredentials | undefined;
	let refreshedExtensionModels: ProviderConfigInput["models"];
	const currentExtension = (): ProviderConfigInput | undefined =>
		extension && refreshedExtensionModels ? { ...extension, models: refreshedExtensionModels } : extension;
	// models.json model overrides are the topmost user-config layer: they apply once,
	// after custom-model upserts, extension model replacement, and legacy OAuth projection.
	const getAllModels = (): AnyModel[] => {
		let models = applyExtension(
			providerId,
			applyModelsJson(providerId, getAllProviderModels(base), config, extension),
			currentExtension(),
		);
		if (extensionOAuthCredential && extension?.oauth?.modifyModels) {
			// The extension hook is chat-only; other model types pass through untouched.
			models = [
				...extension.oauth.modifyModels(
					models.filter((model) => isModelType(model, "chat")),
					extensionOAuthCredential,
				),
				...models.filter((model) => !isModelType(model, "chat")),
			];
		}
		return models.map((model) => applyModelOverrides(model, config));
	};
	// Validate eagerly so registration/reload reports structural errors immediately.
	getAllModels();
	const apiKey = composeApiKeyAuth(providerId, base, config, extension);
	const oauth = composeOAuthAuth(providerId, base, config, extension);
	if (!apiKey && !oauth) throw new Error(`Provider ${providerId}: no authentication method configured.`);

	// The base implements an api it lists for the model's type, or one it has a model of that type on: the
	// only signal before providers listed their apis, kept so a provider that lists none routes as before.
	const baseImplements = (model: AnyModel): boolean => {
		if (!base) return false;
		const type = model.type ?? "chat";
		const listed = type === "image" ? base.imageApis : type === "classifier" ? base.classifierApis : base.chatApis;
		if (listed?.includes(model.api)) return true;
		return getAllProviderModels(base).some((entry) => (entry.type ?? "chat") === type && entry.api === model.api);
	};
	const streamWith = (
		model: Model<Api>,
		context: TranscriptContext,
		options: StreamOptions | undefined,
		simple: boolean,
	): AssistantMessageEventStream =>
		lazyStream(
			model,
			async () => {
				if (extension?.streamSimple && model.api === extension.api) {
					return extension.streamSimple(model, context, options as SimpleStreamOptions);
				}
				if (base && baseImplements(model)) {
					return simple
						? base.streamSimple(model, context, options as SimpleStreamOptions)
						: base.stream(model, context, options);
				}
				const api = getApiProvider(model.api);
				if (!api) throw new Error(`No API provider registered for api: ${model.api}`);
				return simple
					? api.streamSimple(model, context, options as SimpleStreamOptions)
					: api.stream(model, context, options);
			},
			undefined,
			options?.signal,
		);

	const provider: Provider = {
		id: providerId,
		name: extension?.name ?? config?.name ?? base?.name ?? extension?.oauth?.name ?? providerId,
		baseUrl: extension?.baseUrl ?? config?.baseUrl ?? base?.baseUrl,
		headers: base?.headers,
		auth: { ...(apiKey ? { apiKey } : {}), ...(oauth ? { oauth } : {}) },
		getModels: () => getAllModels().filter((model) => isModelType(model, "chat")),
		getAllModels,
		getDefaultModelId:
			extension?.getDefaultModelId || base?.getDefaultModelId
				? () => {
						try {
							const id = extension?.getDefaultModelId?.();
							if (id !== undefined) return id;
						} catch {
							// A failed extension must not hide the base provider's recommendation.
						}
						return base?.getDefaultModelId?.();
					}
				: undefined,
		// Extension hooks read context.credential, so they need the default credential refresh.
		refreshModelsAuth:
			extension?.refreshModels || extension?.oauth?.modifyModels ? undefined : base?.refreshModelsAuth,
		refreshModels:
			base?.refreshModels || extension?.refreshModels || extension?.oauth?.modifyModels
				? async (context) => {
						await base?.refreshModels?.(context);
						let refreshed: NonNullable<ProviderConfigInput["models"]> | undefined;
						if (extension?.refreshModels) refreshed = await extension.refreshModels(context);
						if (context.signal.aborted) return;
						const oauthCredential = context.credential?.type === "oauth" ? context.credential : undefined;
						await context.publish({
							update: () => {
								if (refreshed) {
									// Validate before publishing the new synchronous list.
									applyExtension(
										providerId,
										applyModelsJson(providerId, getAllProviderModels(base), config, extension),
										{
											...extension,
											models: refreshed,
										},
									);
									refreshedExtensionModels = refreshed;
								}
								extensionOAuthCredential = oauthCredential;
							},
						});
					}
				: undefined,
		filterModels: base?.filterModels
			? (models, credential: Credential | undefined) => base.filterModels!(models, credential)
			: undefined,
		filterAllModels: base?.filterAllModels
			? (models, credential: Credential | undefined) => base.filterAllModels!(models, credential)
			: undefined,
		stream: (model, context, options) => streamWith(model, context, options, false),
		streamSimple: (model, context, options) => streamWith(model, context, options, true),
	};

	const fetchDeferred = base?.fetchDeferred;
	if (fetchDeferred) {
		provider.fetchDeferred = (model, handle, options) => fetchDeferred(model, handle, options);
	}
	const cancelDeferred = base?.cancelDeferred;
	if (cancelDeferred) {
		provider.cancelDeferred = (model, handle, options) => cancelDeferred(model, handle, options);
	}
	// Order, as for chat: the extension's implementation of the model's api, the base provider's if it
	// implements that api (it may adapt requests, such as Cloudflare's account placeholder), pi-ai's built-in
	// one. The methods exist only when a layer can hold models of that type, so a chat-only provider has none.
	const holds = (type: ModelType) =>
		config?.models?.some((entry) => (entry.type ?? "chat") === type) ||
		extension?.models?.some((entry) => entry.type === type) ||
		extension?.refreshModels !== undefined;
	const extensionImages = extension?.images;
	const generateImages = base?.generateImages;
	if (generateImages || Object.keys(extensionImages ?? {}).length > 0 || holds("image")) {
		provider.generateImages = (model, context, options) => {
			const implementation =
				extensionImages?.[model.api] ??
				(generateImages && baseImplements(model) ? { generateImages } : getImagesApiProvider(model.api));
			if (implementation) return implementation.generateImages(model, context, options);
			return Promise.resolve(
				imageErrorResult(model, new Error(`Provider ${providerId} has no image implementation for "${model.api}"`)),
			);
		};
	}
	const extensionClassifiers = extension?.classifiers;
	const classify = base?.classify;
	if (classify || Object.keys(extensionClassifiers ?? {}).length > 0 || holds("classifier")) {
		provider.classify = (model, context, options) => {
			const implementation =
				extensionClassifiers?.[model.api] ??
				(classify && baseImplements(model) ? { classify } : getClassifierApiProvider(model.api));
			if (implementation) return implementation.classify(model, context, options);
			return Promise.resolve(
				classifierErrorResult(
					model,
					new Error(`Provider ${providerId} has no classifier implementation for "${model.api}"`),
				),
			);
		};
	}

	return provider;
}

export function resolveConfiguredModelHeaders(
	model: AnyModel,
	config: ModelsJsonProvider | undefined,
	extension: ProviderConfigInput | undefined,
	env?: Record<string, string>,
): Record<string, string> | undefined {
	return resolveHeadersOrThrow(
		rawModelHeaders(model, config, extension),
		`model "${model.provider}/${model.id}"`,
		env,
	);
}

export interface CompatibilityRequestConfig {
	headers?: ProviderHeaders;
	authHeader: boolean;
}

export function resolveCompatibilityRequestConfig(
	model: AnyModel,
	config: ModelsJsonProvider | undefined,
	extension: ProviderConfigInput | undefined,
): CompatibilityRequestConfig {
	const configured = resolveHeadersOrThrow(
		{ ...configuredHeaders(config, extension), ...rawModelHeaders(model, config, extension) },
		`model "${model.provider}/${model.id}"`,
	);
	return {
		headers: model.headers || configured ? { ...model.headers, ...configured } : undefined,
		authHeader: extension?.authHeader ?? config?.authHeader ?? false,
	};
}

export function configuredRequestAuthStatus(
	config: ModelsJsonProvider | undefined,
	extension: ProviderConfigInput | undefined,
): AuthStatus | undefined {
	const value = configuredApiKey(config, extension);
	if (value === undefined) return undefined;
	if (isCommandConfigValue(value)) return { configured: true, source: "models_json_command" };
	const names = getConfigValueEnvVarNames(value);
	if (names.length > 0) {
		return isConfigValueConfigured(value)
			? { configured: true, source: "environment", label: names.join(", ") }
			: { configured: false };
	}
	return { configured: true, source: extension?.apiKey !== undefined ? "fallback" : "models_json_key" };
}
