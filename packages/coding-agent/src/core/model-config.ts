/** Immutable, credential-blind models.json snapshot. */

import { readFile } from "node:fs/promises";
import { type Static, Type } from "typebox";
import { Compile } from "typebox/compile";
import type { TLocalizedValidationError } from "typebox/error";
import { stripJsonComments } from "../utils/json.ts";
import { normalizePath } from "../utils/paths.ts";
import { stripBom } from "../utils/text.ts";
import {
	ModelCostSchema,
	ModelInputLimitsSchema,
	ModelInputModalitySchema,
	ModelPromptCacheSchema,
	PartialModelCostSchema,
	ProviderCompatSchema,
	SystemOneCompatSchema,
	ThinkingLevelMapSchema,
} from "./pi-ai-schemas.ts";

const SamplingParamsSchema = Type.Record(Type.String(), Type.Unknown());
const SamplingParamsByThinkingLevelSchema = Type.Object(
	{
		off: Type.Optional(SamplingParamsSchema),
		minimal: Type.Optional(SamplingParamsSchema),
		low: Type.Optional(SamplingParamsSchema),
		medium: Type.Optional(SamplingParamsSchema),
		high: Type.Optional(SamplingParamsSchema),
		xhigh: Type.Optional(SamplingParamsSchema),
		max: Type.Optional(SamplingParamsSchema),
	},
	{ description: "samplingParams per thinking level, merged over samplingParams." },
);

const SamplingParamsFieldSchema = Type.Record(Type.String(), Type.Unknown(), {
	description: "Fields merged into every request body. Applies only to OpenAI-compatible APIs.",
});
const HeadersSchema = Type.Record(Type.String(), Type.String(), {
	description: "Request headers. Values resolve like apiKey.",
});

/** Model fields shared by models entries and modelOverrides entries. Defaults apply only to models entries. */
const ModelFieldDescriptions = {
	name: "Display name, also matched by --model patterns.",
	reasoning: "Whether the model supports thinking.",
	contextWindow: "Context window in tokens.",
	maxTokens: "Maximum output tokens.",
	output: 'Output modalities. Must include "image"; "text" means the model can also return text.',
} as const;

/** An image model's output modalities, with the default a models entry fills in. */
function modelOutputSchema(defaultValue?: ["image"]) {
	return Type.Array(Type.Union([Type.Literal("text"), Type.Literal("image")]), {
		contains: Type.Literal("image"),
		description: ModelFieldDescriptions.output,
		...(defaultValue && { default: defaultValue }),
	});
}

/** The ID and name every models entry has, listed before its api. */
const ModelIdentityFields = {
	id: Type.String({ minLength: 1, description: "Model ID sent to the API." }),
	name: Type.Optional(Type.String({ minLength: 1, description: ModelFieldDescriptions.name })),
};

/** The other fields every models entry has, whatever its type. */
const ModelDefinitionFields = {
	baseUrl: Type.Optional(Type.String({ minLength: 1, description: "Overrides the provider baseUrl." })),
	input: Type.Optional(Type.Array(ModelInputModalitySchema, { default: ["text"] })),
	inputLimits: Type.Optional(ModelInputLimitsSchema),
	cost: Type.Optional(ModelCostSchema),
	headers: Type.Optional(HeadersSchema),
};

/** The api of image and classifier entries: the provider api describes its chat models. */
const NonChatApiSchema = Type.Optional(
	Type.String({
		minLength: 1,
		description:
			"API for this model. Required unless the entry replaces the provider's model of the same type and ID, whose api it then keeps; the provider api applies to chat models only.",
	}),
);

const ChatModelDefinitionSchema = Type.Object({
	type: Type.Optional(Type.Literal("chat", { default: "chat", description: "A chat model." })),
	...ModelIdentityFields,
	api: Type.Optional(Type.String({ minLength: 1, description: "Overrides the provider api." })),
	...ModelDefinitionFields,
	reasoning: Type.Optional(Type.Boolean({ default: false, description: ModelFieldDescriptions.reasoning })),
	thinkingLevelMap: Type.Optional(ThinkingLevelMapSchema),
	promptCache: Type.Optional(ModelPromptCacheSchema),
	contextWindow: Type.Optional(
		Type.Number({ exclusiveMinimum: 0, default: 128000, description: ModelFieldDescriptions.contextWindow }),
	),
	maxTokens: Type.Optional(
		Type.Number({ exclusiveMinimum: 0, default: 16384, description: ModelFieldDescriptions.maxTokens }),
	),
	samplingParams: Type.Optional(SamplingParamsFieldSchema),
	samplingParamsByThinkingLevel: Type.Optional(SamplingParamsByThinkingLevelSchema),
	compat: Type.Optional(ProviderCompatSchema),
});

const ImageModelDefinitionSchema = Type.Object({
	type: Type.Literal("image", { description: "An image generation model." }),
	...ModelIdentityFields,
	api: NonChatApiSchema,
	...ModelDefinitionFields,
	output: Type.Optional(modelOutputSchema(["image"])),
});

const ClassifierModelDefinitionSchema = Type.Object({
	type: Type.Literal("classifier", { description: "A decision model." }),
	...ModelIdentityFields,
	api: NonChatApiSchema,
	...ModelDefinitionFields,
	contextWindow: Type.Number({ exclusiveMinimum: 0, description: ModelFieldDescriptions.contextWindow }),
	compat: Type.Optional(SystemOneCompatSchema),
});

const ModelDefinitionSchema = Type.Union([
	ChatModelDefinitionSchema,
	ImageModelDefinitionSchema,
	ClassifierModelDefinitionSchema,
]);

/** Override fields every model type has. */
const ModelOverrideFields = {
	name: Type.Optional(Type.String({ minLength: 1, description: ModelFieldDescriptions.name })),
	input: Type.Optional(Type.Array(ModelInputModalitySchema)),
	inputLimits: Type.Optional(ModelInputLimitsSchema),
	cost: Type.Optional(PartialModelCostSchema),
	headers: Type.Optional(HeadersSchema),
};

const ModelOverrideSchema = Type.Object({
	name: ModelOverrideFields.name,
	reasoning: Type.Optional(Type.Boolean({ description: ModelFieldDescriptions.reasoning })),
	thinkingLevelMap: Type.Optional(ThinkingLevelMapSchema),
	input: ModelOverrideFields.input,
	inputLimits: ModelOverrideFields.inputLimits,
	cost: ModelOverrideFields.cost,
	promptCache: Type.Optional(ModelPromptCacheSchema),
	contextWindow: Type.Optional(
		Type.Number({ exclusiveMinimum: 0, description: ModelFieldDescriptions.contextWindow }),
	),
	maxTokens: Type.Optional(Type.Number({ exclusiveMinimum: 0, description: ModelFieldDescriptions.maxTokens })),
	samplingParams: Type.Optional(SamplingParamsFieldSchema),
	samplingParamsByThinkingLevel: Type.Optional(SamplingParamsByThinkingLevelSchema),
	headers: ModelOverrideFields.headers,
	compat: Type.Optional(ProviderCompatSchema),
});

const ImageModelOverrideSchema = Type.Object({
	...ModelOverrideFields,
	output: Type.Optional(modelOutputSchema()),
});

const ClassifierModelOverrideSchema = Type.Object({
	...ModelOverrideFields,
	contextWindow: Type.Optional(
		Type.Number({ exclusiveMinimum: 0, description: ModelFieldDescriptions.contextWindow }),
	),
	compat: Type.Optional(SystemOneCompatSchema),
});

/** Provider fields besides its models and model override maps. */
const ProviderFields = {
	name: Type.Optional(Type.String({ minLength: 1, description: "Display name." })),
	baseUrl: Type.Optional(
		Type.String({ minLength: 1, description: "API base URL. Also applies to the provider's built-in models." }),
	),
	apiKey: Type.Optional(
		Type.String({
			minLength: 1,
			description: 'Literal key, "$NAME" environment interpolation, or "!command" output.',
		}),
	),
	api: Type.Optional(
		Type.String({
			minLength: 1,
			description:
				'API for the provider\'s chat models, such as "openai-completions", "openai-responses", "anthropic-messages", or "google-generative-ai".',
		}),
	),
	oauth: Type.Optional(Type.Literal("radius", { description: "OAuth login flow. Requires baseUrl." })),
	headers: Type.Optional(HeadersSchema),
	compat: Type.Optional(ProviderCompatSchema),
	authHeader: Type.Optional(
		Type.Boolean({ default: false, description: "Whether to send the resolved API key as Authorization: Bearer." }),
	),
};

const ProviderConfigSchema = Type.Object({
	...ProviderFields,
	models: Type.Optional(Type.Array(ModelDefinitionSchema)),
	modelOverrides: Type.Optional(Type.Record(Type.String(), ModelOverrideSchema)),
	imageModelOverrides: Type.Optional(Type.Record(Type.String(), ImageModelOverrideSchema)),
	classifierModelOverrides: Type.Optional(Type.Record(Type.String(), ClassifierModelOverrideSchema)),
});

const ModelsConfigProperties = {
	providers: Type.Record(Type.String(), ProviderConfigSchema),
};

export const ModelsConfigSchema = Type.Object({
	$schema: Type.Optional(Type.String()),
	...ModelsConfigProperties,
});

/** Entry schemas rendered into docs/models-configuration.md. */
export const ModelsJsonSchemas = {
	provider: ProviderConfigSchema,
	models: {
		chat: ChatModelDefinitionSchema,
		image: ImageModelDefinitionSchema,
		classifier: ClassifierModelDefinitionSchema,
	},
	modelOverride: ModelOverrideSchema,
	imageModelOverride: ImageModelOverrideSchema,
	classifierModelOverride: ClassifierModelOverrideSchema,
};

const validateModelsConfig = Compile(ModelsConfigSchema);

/**
 * models.json with its models entries left open. Each entry matches one of three schemas; errors are
 * reported against the one its `type` selects, not against all three.
 */
const ModelsConfigShapeSchema = Type.Object({
	$schema: Type.Optional(Type.String()),
	providers: Type.Record(
		Type.String(),
		Type.Object({
			...ProviderFields,
			models: Type.Optional(Type.Array(Type.Unknown())),
			modelOverrides: Type.Optional(Type.Record(Type.String(), ModelOverrideSchema)),
			imageModelOverrides: Type.Optional(Type.Record(Type.String(), ImageModelOverrideSchema)),
			classifierModelOverrides: Type.Optional(Type.Record(Type.String(), ClassifierModelOverrideSchema)),
		}),
	),
});

const modelDefinitionSchemas = {
	chat: ChatModelDefinitionSchema,
	image: ImageModelDefinitionSchema,
	classifier: ClassifierModelDefinitionSchema,
};

export type ModelsJsonModel = Static<typeof ModelDefinitionSchema>;
export type ModelsJsonModelOverride = Static<typeof ModelOverrideSchema>;
export type ModelsJsonImageModelOverride = Static<typeof ImageModelOverrideSchema>;
export type ModelsJsonClassifierModelOverride = Static<typeof ClassifierModelOverrideSchema>;
export type ModelsJsonProvider = Static<typeof ProviderConfigSchema>;

function formatValidationPath(error: TLocalizedValidationError): string {
	if (error.keyword === "required") {
		const requiredProperties = (error.params as { requiredProperties?: string[] }).requiredProperties;
		const requiredProperty = requiredProperties?.[0];
		if (requiredProperty) {
			const basePath = error.instancePath.replace(/^\//, "").replace(/\//g, ".");
			return basePath ? `${basePath}.${requiredProperty}` : requiredProperty;
		}
	}
	const path = error.instancePath.replace(/^\//, "").replace(/\//g, ".");
	return path || "root";
}

/** The schema errors of a models.json value, one line each. Runs only for a file that failed validation. */
function modelsConfigErrors(value: unknown): string[] {
	// Compiled here, not at startup: they serve only a file that failed validation.
	const lines = [...Compile(ModelsConfigShapeSchema).Errors(value)].map(formatValidationError);
	// The value failed validation, so any part of it may be malformed: walk only what is there.
	const providers = isRecord(value) && isRecord(value.providers) ? value.providers : {};
	for (const [providerId, provider] of Object.entries(providers)) {
		const models = isRecord(provider) && Array.isArray(provider.models) ? provider.models : [];
		const path = `/providers/${providerId.replaceAll("~", "~0").replaceAll("/", "~1")}/models`;
		for (const [index, entry] of models.entries()) lines.push(...modelEntryErrors(entry, `${path}/${index}`));
	}
	return lines;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatValidationError(error: TLocalizedValidationError): string {
	return `  - ${formatValidationPath(error)}: ${error.message}`;
}

/** The errors of one models entry against the schema its `type` (omitted: chat) selects. */
function modelEntryErrors(entry: unknown, path: string): string[] {
	const type = isRecord(entry) ? entry.type : undefined;
	const selected = type === undefined ? "chat" : type;
	if (selected !== "chat" && selected !== "image" && selected !== "classifier") {
		return [`  - ${path.slice(1).replaceAll("/", ".")}.type: must be "chat", "image" or "classifier"`];
	}
	const validator = Compile(modelDefinitionSchemas[selected]);
	return [...validator.Errors(entry)].map((error) =>
		formatValidationError({ ...error, instancePath: `${path}${error.instancePath}` }),
	);
}

function deepFreeze<T>(value: T): T {
	if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
	for (const child of Object.values(value)) deepFreeze(child);
	return Object.freeze(value);
}

/** One immutable load of models.json. */
export class ModelConfig {
	private readonly providers: ReadonlyMap<string, ModelsJsonProvider>;
	private readonly error: string | undefined;

	private constructor(providers: ReadonlyMap<string, ModelsJsonProvider>, error?: string) {
		this.providers = providers;
		this.error = error;
	}

	static async load(modelsJsonPath: string | undefined): Promise<ModelConfig> {
		if (!modelsJsonPath) return new ModelConfig(new Map());
		const path = normalizePath(modelsJsonPath);
		let content: string;
		try {
			content = await readFile(path, "utf-8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return new ModelConfig(new Map());
			return new ModelConfig(
				new Map(),
				`Failed to load models.json: ${error instanceof Error ? error.message : error}\n\nFile: ${path}`,
			);
		}

		let parsed: unknown;
		try {
			parsed = JSON.parse(stripJsonComments(stripBom(content)));
		} catch (error) {
			return new ModelConfig(
				new Map(),
				`Failed to parse models.json: ${error instanceof Error ? error.message : error}\n\nFile: ${path}`,
			);
		}

		if (!validateModelsConfig.Check(parsed)) {
			const errors = modelsConfigErrors(parsed).join("\n") || "Unknown schema error";
			return new ModelConfig(new Map(), `Invalid models.json schema:\n${errors}\n\nFile: ${path}`);
		}

		const providers = new Map<string, ModelsJsonProvider>();
		for (const [providerId, provider] of Object.entries(parsed.providers)) {
			providers.set(providerId, deepFreeze(structuredClone(provider)));
		}
		return new ModelConfig(providers);
	}

	getProvider(providerId: string): ModelsJsonProvider | undefined {
		return this.providers.get(providerId);
	}

	getProviderIds(): readonly string[] {
		return [...this.providers.keys()];
	}

	getError(): string | undefined {
		return this.error;
	}
}
