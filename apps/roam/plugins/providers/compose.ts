// A provider's models composed with its configuration, in pi's order (`provider-composer.ts`' `applyModelsJson`,
// `modelFromJson`, `findModelDefaults`, `applyModelOverride`): the base (a catalog cut to the account's ids), then the
// connection (`baseUrl` over every model, `compat` merged), then the custom models upserted by id with their defaults
// from the models before them, then the overrides by id. One pure function, linear: a custom model's defaults are
// keyed reads of indexes kept as models are upserted, never a scan per model. A model the configuration doesn't touch
// keeps its object. Configured headers are never in a definition: a custom model has none, as in pi.

import type { Api, MessageData, Model } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import type { FileModelValue, FileOverrideValue } from "./models-file-schema.ts";

/** The part of a configuration that shapes the models: its connection, custom models and overrides. */
export type ModelsConfig = {
	readonly baseUrl?: string;
	readonly api?: string;
	readonly compat?: Readonly<Record<string, unknown>>;
	readonly models?: readonly FileModelValue[];
	readonly modelOverrides?: Readonly<Record<string, FileOverrideValue>>;
};

/** The composed models, or why a custom model can't be made (a value-free reason). */
export type Composed =
	| { readonly kind: "models"; readonly models: readonly Model<Api>[] }
	| { readonly kind: "failed"; readonly reason: MessageData };

/**
 * The models of a provider of pi-ai provider `providerType` with base models `base` and configuration `config` (none:
 * `base` itself), in pi's order.
 */
export function composeModels(
	providerType: string,
	base: readonly Model<Api>[],
	config: ModelsConfig | null,
): Composed {
	if (config === null) return { kind: "models", models: base };
	const models = base.map((model) => withConnection(model, config));
	const defaults = new Defaults(models);
	for (const definition of config.models ?? []) {
		const at = defaults.at(definition.id);
		const made = modelFromConfig(providerType, definition, config, defaults.of(definition, config));
		if (made.kind === "failed") return made;
		if (at === undefined) {
			models.push(made.model);
			defaults.added(models.length - 1, made.model);
		} else {
			defaults.replaced(at, models[at]!, made.model);
			models[at] = made.model;
		}
	}
	const overrides = config.modelOverrides;
	if (overrides !== undefined) {
		for (const [at, model] of models.entries()) {
			const override = Object.hasOwn(overrides, model.id) ? overrides[model.id] : undefined;
			if (override !== undefined) models[at] = applyOverride(model, override);
		}
	}
	return { kind: "models", models };
}

/** `model` with the configuration's connection: its `baseUrl` and `compat` merged; itself when neither changes it. */
function withConnection(model: Model<Api>, config: ModelsConfig): Model<Api> {
	const baseUrl = config.baseUrl ?? model.baseUrl;
	if (baseUrl === model.baseUrl && config.compat === undefined) return model;
	return { ...model, baseUrl, compat: mergeCompat(model.compat, config.compat) as Model<Api>["compat"] };
}

/**
 * The models to take a custom model's defaults from, indexed as pi looks them up (`findModelDefaults`): by id, the
 * first of an API, the first of `openai-completions`, the first. Kept in step as models are added or replaced.
 */
class Defaults {
	readonly #models: readonly Model<Api>[];
	readonly #byId = new Map<string, number>();
	/** The positions of each API's models, in order: the first is the API's first model. */
	readonly #byApi = new Map<string, number[]>();

	constructor(models: readonly Model<Api>[]) {
		this.#models = models;
		for (const [at, model] of models.entries()) this.added(at, model);
	}

	/** The position of the model with id `id`, if any. */
	at(id: string): number | undefined {
		return this.#byId.get(id);
	}

	/** The model custom model `definition` takes its defaults from, in pi's order. */
	of(definition: FileModelValue, config: ModelsConfig): Model<Api> | undefined {
		const byId = this.#byId.get(definition.id);
		if (byId !== undefined) return this.#models[byId];
		const first = (api: string | undefined) => {
			const at = api === undefined ? undefined : this.#byApi.get(api)?.[0];
			return at === undefined ? undefined : this.#models[at];
		};
		return first(definition.api ?? config.api) ?? first("openai-completions") ?? this.#models[0];
	}

	/** Model `model` was added at `at`, after every model before it. */
	added(at: number, model: Model<Api>): void {
		if (!this.#byId.has(model.id)) this.#byId.set(model.id, at);
		const of = this.#byApi.get(model.api);
		if (of === undefined) this.#byApi.set(model.api, [at]);
		else of.push(at);
	}

	/** The model at `at` was `before` and is `after` now (the same id): its API's positions move when the API does. */
	replaced(at: number, before: Model<Api>, after: Model<Api>): void {
		if (before.api === after.api) return;
		const from = this.#byApi.get(before.api);
		from?.splice(from.indexOf(at), 1);
		const to = this.#byApi.get(after.api);
		if (to === undefined) this.#byApi.set(after.api, [at]);
		else {
			const later = to.findIndex((one) => one > at);
			to.splice(later < 0 ? to.length : later, 0, at);
		}
	}
}

/** What making a custom model came to. */
type Made =
	| { readonly kind: "made"; readonly model: Model<Api> }
	| { readonly kind: "failed"; readonly reason: MessageData };

/** Custom model `definition` with its defaults from `defaults`, as pi's `modelFromJson` makes it. */
function modelFromConfig(
	providerType: string,
	definition: FileModelValue,
	config: ModelsConfig,
	defaults: Model<Api> | undefined,
): Made {
	const api = definition.api ?? config.api ?? defaults?.api;
	if (api === undefined) return { kind: "failed", reason: messages.message("composeNoApi", definition.id) };
	const baseUrl = definition.baseUrl ?? config.baseUrl ?? defaults?.baseUrl;
	if (baseUrl === undefined) return { kind: "failed", reason: messages.message("composeNoAddress", definition.id) };
	return {
		kind: "made",
		model: {
			id: definition.id,
			name: definition.name ?? definition.id,
			api,
			provider: providerType,
			baseUrl,
			reasoning: definition.reasoning ?? false,
			thinkingLevelMap: definition.thinkingLevelMap,
			input: definition.input ?? ["text"],
			inputLimits: definition.inputLimits,
			cost: definition.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			promptCache: definition.promptCache,
			contextWindow: definition.contextWindow ?? 128_000,
			maxTokens: definition.maxTokens ?? 16_384,
			samplingParams: definition.samplingParams,
			samplingParamsByThinkingLevel: definition.samplingParamsByThinkingLevel,
			headers: undefined,
			compat: mergeCompat(config.compat, definition.compat) as Model<Api>["compat"],
		},
	};
}

/** The compat fields merged one level deeper, as pi merges them. */
const NESTED_COMPAT = ["openRouterRouting", "vercelGatewayRouting", "chatTemplateKwargs", "chatTemplateArgs"] as const;

/** `override` over `base` (either absent), the nested records merged too (pi's `mergeCompat`). */
function mergeCompat(
	base: Readonly<Record<string, unknown>> | undefined,
	override: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> | undefined {
	if (override === undefined) return base;
	const merged: Record<string, unknown> = { ...base, ...override };
	for (const key of NESTED_COMPAT) {
		const below = base?.[key];
		const above = override[key];
		if (isRecord(below) || isRecord(above)) {
			merged[key] = { ...(isRecord(below) ? below : {}), ...(isRecord(above) ? above : {}) };
		}
	}
	return merged;
}

/** Whether `value` (a compat field: JSON from a checked configuration) is an object. */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/** `model` with `override`'s fields (pi's `applyModelOverride`). */
function applyOverride(model: Model<Api>, override: FileOverrideValue): Model<Api> {
	const cost = override.cost;
	return {
		...model,
		name: override.name ?? model.name,
		reasoning: override.reasoning ?? model.reasoning,
		thinkingLevelMap: override.thinkingLevelMap
			? { ...model.thinkingLevelMap, ...override.thinkingLevelMap }
			: model.thinkingLevelMap,
		input: override.input ?? model.input,
		inputLimits: mergeInputLimits(model.inputLimits, override.inputLimits),
		cost:
			cost === undefined
				? model.cost
				: {
						input: cost.input ?? model.cost.input,
						output: cost.output ?? model.cost.output,
						cacheRead: cost.cacheRead ?? model.cost.cacheRead,
						cacheWrite: cost.cacheWrite ?? model.cost.cacheWrite,
						imageOutput: cost.imageOutput ?? model.cost.imageOutput,
						tiers: cost.tiers ?? model.cost.tiers,
					},
		promptCache: override.promptCache ? { ...model.promptCache, ...override.promptCache } : model.promptCache,
		contextWindow: override.contextWindow ?? model.contextWindow,
		maxTokens: override.maxTokens ?? model.maxTokens,
		samplingParams: override.samplingParams
			? { ...model.samplingParams, ...override.samplingParams }
			: model.samplingParams,
		samplingParamsByThinkingLevel: mergeSamplingByLevel(
			model.samplingParamsByThinkingLevel,
			override.samplingParamsByThinkingLevel,
		),
		compat: mergeCompat(model.compat, override.compat) as Model<Api>["compat"],
	};
}

/** `override`'s input limits over `base`'s, images and their resize merged too (pi's `mergeInputLimits`). */
function mergeInputLimits(
	base: Model<Api>["inputLimits"],
	override: FileOverrideValue["inputLimits"],
): Model<Api>["inputLimits"] {
	if (override === undefined) return base;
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

/** The thinking levels a model's sampling parameters are kept for. */
const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** `override`'s sampling parameters per level over `base`'s, each level merged (pi's). */
function mergeSamplingByLevel(
	base: Model<Api>["samplingParamsByThinkingLevel"],
	override: FileOverrideValue["samplingParamsByThinkingLevel"],
): Model<Api>["samplingParamsByThinkingLevel"] {
	if (override === undefined) return base;
	const merged = { ...base };
	for (const level of LEVELS) {
		const params = override[level];
		if (params !== undefined) merged[level] = { ...base?.[level], ...params };
	}
	return merged;
}
