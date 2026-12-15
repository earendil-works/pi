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

const ModelOutputSchema = Type.Array(Type.Union([Type.Literal("text"), Type.Literal("image")]), {
	contains: Type.Literal("image"),
	description: ModelFieldDescriptions.output,
});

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
			"API for this model. The provider api applies to chat models only; without this field the model takes the api of the provider's model of the same type and ID, or of another model of that type.",
	}),
);

const ChatModelDefinitionSchema = Type.Object({
	type: Type.Optional(Type.Literal("chat", { description: 'Model type. Omitted means "chat".' })),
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
	output: Type.Optional({ ...ModelOutputSchema, default: ["image"] }),
});

const ClassifierModelDefinitionSchema = Type.Object({
	type: Type.Literal("classifier", { description: "A decision model." }),
	...ModelIdentityFields,
	api: NonChatApiSchema,
	...ModelDefinitionFields,
	contextWindow: Type.Number({ exclusiveMinimum: 0, description: ModelFieldDescriptions.contextWindow }),
	compat: Type.Optional(ProviderCompatSchema),
});

const ModelDefinitionSchema = Type.Union([
	ChatModelDefinitionSchema,
	ImageModelDefinitionSchema,
	ClassifierModelDefinitionSchema,
]);

/** Fields every modelOverrides entry has, whatever the type of the model it changes. */
const ModelOverrideFields = {
	name: Type.Optional(Type.String({ minLength: 1, description: ModelFieldDescriptions.name })),
	input: Type.Optional(Type.Array(ModelInputModalitySchema)),
	inputLimits: Type.Optional(ModelInputLimitsSchema),
	cost: Type.Optional(PartialModelCostSchema),
	headers: Type.Optional(HeadersSchema),
};

const ChatModelOverrideSchema = Type.Object({
	type: Type.Optional(Type.Literal("chat", { description: 'Type of the model to change. Omitted means "chat".' })),
	...ModelOverrideFields,
	reasoning: Type.Optional(Type.Boolean({ description: ModelFieldDescriptions.reasoning })),
	thinkingLevelMap: Type.Optional(ThinkingLevelMapSchema),
	promptCache: Type.Optional(ModelPromptCacheSchema),
	contextWindow: Type.Optional(
		Type.Number({ exclusiveMinimum: 0, description: ModelFieldDescriptions.contextWindow }),
	),
	maxTokens: Type.Optional(Type.Number({ exclusiveMinimum: 0, description: ModelFieldDescriptions.maxTokens })),
	samplingParams: Type.Optional(SamplingParamsFieldSchema),
	samplingParamsByThinkingLevel: Type.Optional(SamplingParamsByThinkingLevelSchema),
	compat: Type.Optional(ProviderCompatSchema),
});

const ImageModelOverrideSchema = Type.Object({
	type: Type.Literal("image", { description: "Changes the image generation model with this ID." }),
	...ModelOverrideFields,
	output: Type.Optional(ModelOutputSchema),
});

const ClassifierModelOverrideSchema = Type.Object({
	type: Type.Literal("classifier", { description: "Changes the decision model with this ID." }),
	...ModelOverrideFields,
	contextWindow: Type.Optional(
		Type.Number({ exclusiveMinimum: 0, description: ModelFieldDescriptions.contextWindow }),
	),
	compat: Type.Optional(ProviderCompatSchema),
});

const ModelOverrideSchema = Type.Union([
	ChatModelOverrideSchema,
	ImageModelOverrideSchema,
	ClassifierModelOverrideSchema,
]);

/** Provider fields besides its models and modelOverrides entries. */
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
	modelOverrides: {
		chat: ChatModelOverrideSchema,
		image: ImageModelOverrideSchema,
		classifier: ClassifierModelOverrideSchema,
	},
};

const validateModelsConfig = Compile(ModelsConfigSchema);

/**
 * models.json with its models and modelOverrides entries left open. Each entry matches one of three schemas;
 * errors are reported against the one its `type` selects, not against all three.
 */
const ModelsConfigShapeSchema = Type.Object({
	$schema: Type.Optional(Type.String()),
	providers: Type.Record(
		Type.String(),
		Type.Object({
			...ProviderFields,
			models: Type.Optional(Type.Array(Type.Unknown())),
			modelOverrides: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
		}),
	),
});

const validateModelsConfigShape = Compile(ModelsConfigShapeSchema);

/** Validators of one models or modelOverrides entry per model type. */
const entryValidators = {
	models: {
		chat: Compile(ChatModelDefinitionSchema),
		image: Compile(ImageModelDefinitionSchema),
		classifier: Compile(ClassifierModelDefinitionSchema),
	},
	modelOverrides: {
		chat: Compile(ChatModelOverrideSchema),
		image: Compile(ImageModelOverrideSchema),
		classifier: Compile(ClassifierModelOverrideSchema),
	},
};

export type ModelsJsonModel = Static<typeof ModelDefinitionSchema>;
export type ModelsJsonModelOverride = Static<typeof ModelOverrideSchema>;
export type ModelsJsonChatModelOverride = Static<typeof ChatModelOverrideSchema>;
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

/** The schema errors of a models.json value, one line each. */
function modelsConfigErrors(value: unknown): string[] {
	if (!validateModelsConfigShape.Check(value)) {
		return [...validateModelsConfigShape.Errors(value)].map(formatValidationError);
	}
	// JSON pointer escaping, as in the paths of the validator's errors.
	const pointer = (segment: string) => segment.replaceAll("~", "~0").replaceAll("/", "~1");
	const lines: string[] = [];
	for (const [providerId, provider] of Object.entries(value.providers)) {
		const path = `/providers/${pointer(providerId)}`;
		for (const [index, entry] of (provider.models ?? []).entries()) {
			lines.push(...entryErrors(entryValidators.models, entry, `${path}/models/${index}`));
		}
		for (const [id, entry] of Object.entries(provider.modelOverrides ?? {})) {
			lines.push(...entryErrors(entryValidators.modelOverrides, entry, `${path}/modelOverrides/${pointer(id)}`));
		}
	}
	return lines;
}

function formatValidationError(error: TLocalizedValidationError): string {
	return `  - ${formatValidationPath(error)}: ${error.message}`;
}

/** The errors of one entry against the schema its `type` (omitted: chat) selects. */
function entryErrors(
	validators: (typeof entryValidators)[keyof typeof entryValidators],
	entry: unknown,
	path: string,
): string[] {
	// Entries are wire input: the shape schema left them unchecked.
	const type = typeof entry === "object" && entry !== null ? ((entry as { type?: unknown }).type ?? "chat") : "chat";
	if (type !== "chat" && type !== "image" && type !== "classifier") {
		return [`  - ${path.slice(1).replaceAll("/", ".")}.type: must be "chat", "image" or "classifier"`];
	}
	return [...validators[type].Errors(entry)].map((error) =>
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
