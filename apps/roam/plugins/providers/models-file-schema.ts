// models.json's shape, pi's format (shared: server and page). Two sets: the file's root as the config file reader checks
// it (closed, so a misspelt `providers` is a problem, never "no providers"; each entry a raw subtree), and pi's open
// shapes of a provider, a model and a model override, built from pi-ai's own parts as pi's `model-config.ts` builds
// them, which the one semantic check (`check-config.ts`) applies to each entry and to every configuration the app writes.
// Configuration pieces stay JSON records on the wire and in storage: a change of pi-ai's schemas changes no contract.

import {
	arr,
	bool,
	lit,
	ModelCostSchema,
	ModelInputLimitsSchema,
	ModelInputModalitySchema,
	ModelPromptCacheSchema,
	map,
	obj,
	openObject,
	opt,
	ProviderCompatSchema,
	type Schema,
	type Static,
	str,
	ThinkingLevelMapSchema,
	unknown,
	unsafe,
} from "@earendil-works/pi-roam/v1";

/** models.json as the config file reader checks it: `providers` required, each entry checked by its owner. */
export const ModelsFileRoot = obj({ providers: map(unknown()) });

/** models.json's value after the reader's check. */
export type ModelsFileValue = Static<typeof ModelsFileRoot>;

/** Fields merged into every request body (OpenAI-compatible APIs). */
const SamplingParams = map(unknown());

/** `samplingParams` per thinking level, merged over `samplingParams`. */
const SamplingParamsByThinkingLevel = openObject({
	off: opt(SamplingParams),
	minimal: opt(SamplingParams),
	low: opt(SamplingParams),
	medium: opt(SamplingParams),
	high: opt(SamplingParams),
	xhigh: opt(SamplingParams),
	max: opt(SamplingParams),
});

/** A count above zero (a context window, an output bound): pi's `exclusiveMinimum: 0`. */
const Positive = unsafe<number>({ type: "number", exclusiveMinimum: 0 });

/** Request headers, by name (an empty value allowed, as pi). */
const Headers = map(str());

/** pi-ai's cost with every rate optional, for an override that changes some of them. */
const PartialModelCost = unsafe<Partial<Static<typeof ModelCostSchema>>>(withoutRequired(ModelCostSchema));

/** A custom model of a provider, as pi takes it. */
export const FileModel = openObject({
	id: str({ min: 1 }),
	name: opt(str({ min: 1 })),
	api: opt(str({ min: 1 })),
	baseUrl: opt(str({ min: 1 })),
	reasoning: opt(bool()),
	thinkingLevelMap: opt(ThinkingLevelMapSchema),
	input: opt(arr(ModelInputModalitySchema)),
	inputLimits: opt(ModelInputLimitsSchema),
	cost: opt(ModelCostSchema),
	promptCache: opt(ModelPromptCacheSchema),
	contextWindow: opt(Positive),
	maxTokens: opt(Positive),
	samplingParams: opt(SamplingParams),
	samplingParamsByThinkingLevel: opt(SamplingParamsByThinkingLevel),
	headers: opt(Headers),
	compat: opt(ProviderCompatSchema),
});

/** A change of one model's fields, as pi takes it (`modelOverrides` by model id). */
export const FileOverride = openObject({
	name: opt(str({ min: 1 })),
	reasoning: opt(bool()),
	thinkingLevelMap: opt(ThinkingLevelMapSchema),
	input: opt(arr(ModelInputModalitySchema)),
	inputLimits: opt(ModelInputLimitsSchema),
	cost: opt(PartialModelCost),
	promptCache: opt(ModelPromptCacheSchema),
	contextWindow: opt(Positive),
	maxTokens: opt(Positive),
	samplingParams: opt(SamplingParams),
	samplingParamsByThinkingLevel: opt(SamplingParamsByThinkingLevel),
	headers: opt(Headers),
	compat: opt(ProviderCompatSchema),
});

/** A provider's entry, as pi takes it: its connection, key, headers, custom models and overrides. */
export const FileProvider = openObject({
	name: opt(str({ min: 1 })),
	baseUrl: opt(str({ min: 1 })),
	apiKey: opt(str({ min: 1 })),
	api: opt(str({ min: 1 })),
	oauth: opt(lit("radius")),
	headers: opt(Headers),
	compat: opt(ProviderCompatSchema),
	authHeader: opt(bool()),
	models: opt(arr(FileModel)),
	modelOverrides: opt(map(FileOverride)),
});

/** A provider's entry after the check. */
export type FileProviderValue = Static<typeof FileProvider>;

/** A custom model after the check. */
export type FileModelValue = Static<typeof FileModel>;

/** A model override after the check. */
export type FileOverrideValue = Static<typeof FileOverride>;

/** `schema` (an object schema) with no property required. */
function withoutRequired(schema: Schema): Schema {
	const { required: _required, ...rest } = schema;
	return rest;
}
