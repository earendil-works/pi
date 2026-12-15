import {
	type AnyModel,
	type ApiKeyCredential,
	type AuthContext,
	type AuthResult,
	type ClassifierModel,
	isModelType,
	type Model,
	type OpenAICompletionsCompat,
	type Provider,
	type ProviderStreamOptions,
	type RefreshModelsContext,
	type ThinkingLevelMap,
} from "@earendil-works/pi-ai";
import { llamaCppClassifyApi } from "@earendil-works/pi-ai/api/llama-cpp-classify.lazy";
import { typesafeSystemOneApi } from "@earendil-works/pi-ai/api/typesafe-system-one.lazy";
import { stream, streamSimple } from "@earendil-works/pi-ai/compat";
import {
	LlamaClient,
	type LlamaModelInfo,
	type LlamaServerProps,
	llamaInferenceUrl,
	normalizeLlamaServerUrl,
} from "./client.ts";
import {
	classifyLlamaModels,
	compareLlamaEntries,
	type LlamaCatalogEntry,
	llamaModelLabel,
	llamaModelRank,
} from "./model-kind.ts";

export const LLAMA_PROVIDER_ID = "llama.cpp";
export const DEFAULT_LLAMA_SERVER_URL = "http://127.0.0.1:9931";
function credentialServerUrl(credential: ApiKeyCredential | undefined): string | undefined {
	const value = credential?.env?.LLAMA_BASE_URL;
	return typeof value === "string" && value.trim() ? normalizeLlamaServerUrl(value) : undefined;
}

/** The server URL from the stored credential, else from `LLAMA_BASE_URL`. */
function configuredServerUrl(
	credential: ApiKeyCredential | undefined,
	envServerUrl: string | undefined,
): string | undefined {
	const configured = credentialServerUrl(credential) ?? envServerUrl?.trim();
	return configured ? normalizeLlamaServerUrl(configured) : undefined;
}

async function resolveServerUrl(
	ctx: AuthContext,
	credential: ApiKeyCredential | undefined,
): Promise<string | undefined> {
	return configuredServerUrl(credential, await ctx.env("LLAMA_BASE_URL"));
}

function modelIsSelectable(model: LlamaModelInfo, routerAutoload: boolean): boolean {
	if (model.status.value === "loaded") return true;
	// llama.cpp reports idle-slept models as "sleeping"; requests wake them automatically.
	if (model.status.value === "sleeping") return true;
	return routerAutoload && model.status.value === "unloaded" && !model.status.failed;
}

/** Selectable entries in list order. Kinds come from the whole catalog: an unselectable preset still claims its repos. */
function selectableEntries(catalog: readonly LlamaModelInfo[], routerAutoload: boolean): LlamaCatalogEntry[] {
	return classifyLlamaModels(catalog)
		.filter((entry) => modelIsSelectable(entry.model, routerAutoload))
		.sort(compareLlamaEntries);
}

async function routerAutoloadEnabled(
	client: LlamaClient,
	catalog: readonly LlamaModelInfo[],
	signal: AbortSignal,
): Promise<boolean> {
	if (!catalog.some((model) => model.status.value === "unloaded")) return false;
	try {
		return (await client.props({ signal })).models_autoload === true;
	} catch {
		return false;
	}
}

function configuredContextWindow(model: LlamaModelInfo): number | undefined {
	const args = model.status.args ?? [];
	for (let index = 0; index < args.length - 1; index++) {
		const flag = args[index];
		if (flag !== "--ctx-size" && flag !== "-c" && flag !== "-ctx") continue;
		const contextWindow = Number(args[index + 1]);
		if (Number.isSafeInteger(contextWindow) && contextWindow > 0) return contextWindow;
	}
	return undefined;
}

function contextWindowOf(model: LlamaModelInfo, cachedContextWindow?: number): number {
	const runtimeContextWindow = model.meta?.n_ctx;
	if (runtimeContextWindow && runtimeContextWindow > 0) return runtimeContextWindow;
	const configuredContext = configuredContextWindow(model);
	if (configuredContext) return configuredContext;
	if (cachedContextWindow && cachedContextWindow > 0) return cachedContextWindow;
	// Unloaded models have no `meta`; the router reports their trained context as `context_length`.
	const trainingContextWindow = model.meta?.n_ctx_train ?? model.context_length;
	return trainingContextWindow && trainingContextWindow > 0 ? trainingContextWindow : 128000;
}

type LlamaClassifierApi = "llama-cpp-classify" | "typesafe-system-one";

/**
 * Whether llama.cpp reports a native decision model. Since llama.cpp 0.6.0, `GET /models` lists
 * `decisions` in `architecture.output_modalities` for these models, including unloaded and sleeping ones.
 * Older servers report `["text"]` or omit `architecture`, so their models are treated as chat models.
 */
function isDecisionModel(model: LlamaModelInfo): boolean {
	return model.architecture?.output_modalities?.includes("decisions") === true;
}

/** Decision-only models cannot generate text and are not listed for chat. */
function isChatModel(model: LlamaModelInfo): boolean {
	return !isDecisionModel(model) || model.architecture?.output_modalities?.includes("text") === true;
}

/**
 * A llama.cpp model used as a classifier. Decision models answer natively through llama.cpp's
 * System One endpoint (`/v1/systemone`). Chat models fall back to `llama-cpp-classify`, which reads
 * answers from next-token label probabilities and takes no images. llama.cpp reads System One images
 * from the `images` list of data URLs, not from TypeSafe's `assets`.
 */
function toPiClassifierModel(
	{ model, kind }: LlamaCatalogEntry,
	serverUrl: string,
	cachedContextWindow?: number,
): ClassifierModel<LlamaClassifierApi> {
	const decision = isDecisionModel(model);
	const image = decision && model.architecture?.input_modalities?.includes("image") === true;
	return {
		type: "classifier",
		id: model.id,
		name: model.id,
		api: decision ? "typesafe-system-one" : "llama-cpp-classify",
		provider: LLAMA_PROVIDER_ID,
		baseUrl: decision ? llamaInferenceUrl(serverUrl) : serverUrl,
		input: image ? ["text", "image"] : ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: contextWindowOf(model, cachedContextWindow),
		rank: llamaModelRank(kind),
		label: llamaModelLabel(kind),
		...(image && { compat: { imageInput: "images", sendImageOptInHeader: false } }),
	};
}

function isLlamaClassifierModel(model: AnyModel): model is ClassifierModel<LlamaClassifierApi> {
	return (
		isModelType(model, "classifier") && (model.api === "llama-cpp-classify" || model.api === "typesafe-system-one")
	);
}

/** The fields of a chat model that say whether it thinks and how Pi asks for it. */
interface LlamaThinking {
	reasoning: boolean;
	thinkingLevelMap?: ThinkingLevelMap;
	compat: Pick<OpenAICompletionsCompat, "supportsReasoningEffort" | "thinkingFormat" | "chatTemplateKwargs">;
}

const NO_THINKING: LlamaThinking = { reasoning: false, compat: { supportsReasoningEffort: false } };

/** Pi's thinking levels above `off`, spelled as llama.cpp's `reasoning_effort` values. */
const EFFORT_LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;

/**
 * Template kwargs for a template with effort levels, as llama-ui sends them. `enable_thinking` is
 * explicit, so a level turns thinking on even where the server or preset sets `reasoning = off`;
 * llama.cpp's top-level `reasoning_effort` only ever turns it off. The effort is the level mapped
 * through `thinkingLevelMap`, and absent for off unless the map gives one.
 */
const EFFORT_KWARGS: OpenAICompletionsCompat["chatTemplateKwargs"] = {
	enable_thinking: { $var: "thinking.enabled" },
	reasoning_effort: { $var: "thinking.effort" },
};

/**
 * How a model thinks, read from its `/props`. A template that renders distinct effort levels gets
 * exactly those levels through `chat_template_kwargs`. For off it gets `reasoning_effort: "none"`
 * only when it renders "none" as a level of its own, which is what llama.cpp does for a top-level
 * "none". A template that only reads `enable_thinking` gets on and off. llama.cpp reports no
 * capability for that, so the template text is searched. Older servers report no effort levels,
 * so their thinking models also take this path.
 */
function thinkingFromProps(props: LlamaServerProps): LlamaThinking {
	const levels = props.chat_template_caps?.reasoning_effort_levels ?? [];
	if (EFFORT_LEVELS.some((level) => levels.includes(level))) {
		// `off: null` would hide off, so a template without a "none" level leaves off unmapped.
		const thinkingLevelMap: ThinkingLevelMap = levels.includes("none") ? { off: "none" } : {};
		for (const level of EFFORT_LEVELS) thinkingLevelMap[level] = levels.includes(level) ? level : null;
		return {
			reasoning: true,
			thinkingLevelMap,
			compat: { supportsReasoningEffort: false, thinkingFormat: "chat-template", chatTemplateKwargs: EFFORT_KWARGS },
		};
	}
	if (props.chat_template?.includes("enable_thinking")) {
		return {
			reasoning: true,
			thinkingLevelMap: { off: "off", minimal: null, low: null, medium: "medium", high: null, xhigh: null },
			compat: { supportsReasoningEffort: false, thinkingFormat: "qwen-chat-template" },
		};
	}
	return NO_THINKING;
}

/** The thinking fields of a stored catalog entry. */
function storedThinking(model: Model<"openai-completions">): LlamaThinking {
	return {
		reasoning: model.reasoning,
		...(model.thinkingLevelMap && { thinkingLevelMap: model.thinkingLevelMap }),
		compat: {
			supportsReasoningEffort: model.compat?.supportsReasoningEffort ?? false,
			...(model.compat?.thinkingFormat && { thinkingFormat: model.compat.thinkingFormat }),
			...(model.compat?.chatTemplateKwargs && { chatTemplateKwargs: model.compat.chatTemplateKwargs }),
		},
	};
}

function toPiModel(
	{ model, kind }: LlamaCatalogEntry,
	serverUrl: string,
	thinking: LlamaThinking = NO_THINKING,
	cachedContextWindow?: number,
): Model<"openai-completions"> {
	const contextWindow = contextWindowOf(model, cachedContextWindow);
	return {
		id: model.id,
		name: model.id,
		api: "openai-completions",
		provider: LLAMA_PROVIDER_ID,
		baseUrl: llamaInferenceUrl(serverUrl),
		reasoning: thinking.reasoning,
		...(thinking.thinkingLevelMap && { thinkingLevelMap: thinking.thinkingLevelMap }),
		input: model.architecture?.input_modalities?.includes("image") ? ["text", "image"] : ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow,
		maxTokens: contextWindow,
		rank: llamaModelRank(kind),
		label: llamaModelLabel(kind),
		compat: {
			supportsStore: false,
			supportsUsageInStreaming: true,
			supportsStrictMode: false,
			maxTokensField: "max_tokens",
			...thinking.compat,
		},
	};
}

export interface LlamaProviderController {
	provider: Provider<"openai-completions">;
	setCatalog(models: readonly LlamaModelInfo[], serverUrl: string, options?: { routerAutoload?: boolean }): void;
}

export function createLlamaProvider(): LlamaProviderController {
	let models: readonly Model<"openai-completions">[] = [];
	let classifiers: readonly ClassifierModel<LlamaClassifierApi>[] = [];
	const fallbackClassifier = llamaCppClassifyApi();
	const decisionClassifier = typesafeSystemOneApi();

	const setCatalog = (
		catalog: readonly LlamaModelInfo[],
		serverUrl: string,
		options: { routerAutoload?: boolean } = {},
	): void => {
		const selectable = selectableEntries(catalog, options.routerAutoload === true);
		models = selectable.filter((entry) => isChatModel(entry.model)).map((entry) => toPiModel(entry, serverUrl));
		classifiers = selectable.map((entry) => toPiClassifierModel(entry, serverUrl));
	};

	const provider: Provider<"openai-completions"> = {
		id: LLAMA_PROVIDER_ID,
		name: "llama.cpp",
		baseUrl: llamaInferenceUrl(DEFAULT_LLAMA_SERVER_URL),
		auth: {
			apiKey: {
				name: "llama.cpp server",
				login: async (interaction): Promise<ApiKeyCredential> => {
					const enteredUrl = await interaction.prompt({
						type: "text",
						message: "llama.cpp server URL",
						placeholder: process.env.LLAMA_BASE_URL ?? DEFAULT_LLAMA_SERVER_URL,
					});
					const serverUrl = normalizeLlamaServerUrl(
						enteredUrl.trim() || process.env.LLAMA_BASE_URL || DEFAULT_LLAMA_SERVER_URL,
					);
					const apiKey = (
						await interaction.prompt({
							type: "secret",
							message: "API key (optional)",
						})
					).trim();
					await new LlamaClient(serverUrl, apiKey || undefined).list({ signal: interaction.signal });
					return {
						type: "api_key",
						key: apiKey || undefined,
						env: { LLAMA_BASE_URL: serverUrl },
					};
				},
				check: async ({ ctx, credential }) => {
					const serverUrl = await resolveServerUrl(ctx, credential);
					return serverUrl
						? { type: "api_key", source: credential ? "stored credential" : "LLAMA_BASE_URL" }
						: undefined;
				},
				resolve: async ({ ctx, credential }): Promise<AuthResult | undefined> => {
					const serverUrl = await resolveServerUrl(ctx, credential);
					if (!serverUrl) return undefined;
					const apiKey = credential?.key ?? (await ctx.env("LLAMA_API_KEY")) ?? "local";
					return {
						auth: { apiKey, baseUrl: llamaInferenceUrl(serverUrl) },
						env: { ...credential?.env, LLAMA_BASE_URL: serverUrl },
						source: credential ? "stored credential" : "LLAMA_BASE_URL",
					};
				},
			},
		},
		getModels: () => models,
		getAllModels: () => [...models, ...classifiers],
		refreshModels: async (context: RefreshModelsContext): Promise<void> => {
			const cachedContextWindows = new Map<string, number>();
			const cachedThinking = new Map<string, LlamaThinking>();
			if (context.stored) {
				const stored = context.stored.models.filter((model) => model.provider === LLAMA_PROVIDER_ID);
				const restored = stored.filter(
					(model): model is Model<"openai-completions"> =>
						isModelType(model, "chat") && model.api === "openai-completions",
				);
				const restoredClassifiers = stored.filter(isLlamaClassifierModel);
				for (const model of [...restored, ...restoredClassifiers]) {
					cachedContextWindows.set(model.id, model.contextWindow);
				}
				for (const model of restored) cachedThinking.set(model.id, storedThinking(model));
				if (
					!(await context.publish({
						update: () => {
							models = restored;
							classifiers = restoredClassifiers;
						},
					}))
				) {
					return;
				}
			}

			if (!context.allowNetwork || context.signal.aborted) return;
			const credential = context.credential?.type === "api_key" ? context.credential : undefined;
			// Refreshes get no AuthContext; Pi's default one, which resolve() reads, is process.env.
			const serverUrl = configuredServerUrl(credential, process.env.LLAMA_BASE_URL);
			if (!serverUrl) return;
			const client = new LlamaClient(serverUrl, credential?.key ?? process.env.LLAMA_API_KEY);
			const catalog = await client.list({ signal: context.signal });
			if (context.signal.aborted) return;
			const routerAutoload = await routerAutoloadEnabled(client, catalog, context.signal);
			if (context.signal.aborted) return;
			const selectable = selectableEntries(catalog, routerAutoload);
			// Loaded and sleeping models report their chat template without loading anything: a sleeping
			// model answers `/props` from the props it cached when it fell asleep, and stays asleep. Unloaded
			// models would have to load, so they keep the thinking support found while they last ran (#10702).
			// Decision models need no template, and llama.cpp reports them in the catalog regardless of status.
			const refreshed = await Promise.all(
				selectable
					.filter((entry) => isChatModel(entry.model))
					.map(async (entry) => {
						const { id, status } = entry.model;
						const cachedContextWindow = cachedContextWindows.get(id);
						if (status.value !== "loaded" && status.value !== "sleeping") {
							return toPiModel(entry, serverUrl, cachedThinking.get(id), cachedContextWindow);
						}
						const props = await client.props({ model: id, signal: context.signal });
						return toPiModel(entry, serverUrl, thinkingFromProps(props), cachedContextWindow);
					}),
			);
			const refreshedClassifiers = selectable.map((entry) =>
				toPiClassifierModel(entry, serverUrl, cachedContextWindows.get(entry.model.id)),
			);
			if (context.signal.aborted) return;
			await context.publish({
				persist: { models: [...refreshed, ...refreshedClassifiers], checkedAt: Date.now() },
				update: () => {
					models = refreshed;
					classifiers = refreshedClassifiers;
				},
			});
		},
		chatApis: ["openai-completions"],
		stream: (model, context, options) => stream(model, context, options as ProviderStreamOptions | undefined),
		streamSimple: (model, context, options) => streamSimple(model, context, options),
		classifierApis: ["typesafe-system-one", "llama-cpp-classify"],
		classify: (model, context, options) =>
			(model.api === "typesafe-system-one" ? decisionClassifier : fallbackClassifier).classify(
				model,
				context,
				options,
			),
	};

	return { provider, setCatalog };
}
