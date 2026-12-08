// Anthropic Claude models: facts that hold on every host that serves them.
// Ids appear dashed (claude-opus-4-8), dotted (claude-opus-4.8), prefixed
// (anthropic/claude-opus-4.8), and dated (claude-opus-5-20260723).

import type { Model, ThinkingLevelMap } from "../../src/types.ts";
import { type ChatModel, mergeCompat, mergeThinking, type ProviderContext } from "../define.ts";
import { normalizeModelsDevModel } from "../sources/models-dev.ts";

function stripPrefix(modelId: string): string {
	return modelId.toLowerCase().replace(/^~?anthropic\//, "");
}

/** Models that accept per-message `output_config` effort changes. */
export function supportsClaudeMidConvoEffort(modelId: string): boolean {
	const id = stripPrefix(modelId);
	return (
		/^claude-opus-(?:5|5[.-]5)(?:-\d{8})?$/.test(id) ||
		/^claude-(?:sonnet|haiku)-5[.-]5(?:-\d{8})?$/.test(id) ||
		/^claude-(?:fable|mythos)-5[.-][12](?:-\d{8})?$/.test(id)
	);
}

/** Models that accept system messages and tool changes after the conversation starts. */
export function supportsClaudeMidConvoChanges(modelId: string): boolean {
	return (
		/^claude-opus-(?:4[.-]8|5(?:[.-]5)?)(?:-\d{8})?$/.test(modelId) ||
		/^claude-(?:sonnet|haiku)-5[.-]5(?:-\d{8})?$/.test(modelId) ||
		/^claude-(?:fable|mythos)-5(?:[.-][12])?(?:-\d{8})?$/.test(modelId)
	);
}

/** Enable per-message effort changes. */
export function enableClaudeMidConvoEffort(model: Model<"anthropic-messages">): void {
	mergeCompat(model, { supportsMidConvoEffort: true });
}

function idIncludesAny(modelId: string, fragments: readonly string[]): boolean {
	return fragments.some((fragment) => modelId.includes(fragment));
}

const ADAPTIVE_THINKING = [
	"opus-4-6",
	"opus-4.6",
	"opus-4-7",
	"opus-4.7",
	"opus-4-8",
	"opus-4.8",
	"opus-5",
	"opus.5",
	"sonnet-4-6",
	"sonnet-4.6",
	"sonnet-5",
	"sonnet.5",
	"haiku-5",
	"haiku.5",
	"fable-5",
	"mythos-5",
];
/**
 * OpenRouter's `~anthropic/claude-*-latest` aliases follow the newest model of each family,
 * all of which use adaptive thinking.
 */
function isClaudeLatestAlias(modelId: string): boolean {
	return /^~anthropic\/claude-[a-z]+-latest$/.test(modelId);
}

const TEMPERATURE_UNSUPPORTED = [
	"opus-4-7",
	"opus-4.7",
	"opus-4-8",
	"opus-4.8",
	"opus-5",
	"opus.5",
	"sonnet-5",
	"sonnet.5",
	"haiku-5-5",
	"haiku-5.5",
];
const MAX_EFFORT_ONLY = ["opus-4-6", "opus-4.6", "sonnet-4-6", "sonnet-4.6"];
const XHIGH_AND_MAX_EFFORT = [
	"opus-4-7",
	"opus-4.7",
	"opus-4-8",
	"opus-4.8",
	"opus-5",
	"opus.5",
	"sonnet-5",
	"sonnet.5",
	"haiku-5",
	"haiku.5",
];

/**
 * Adaptive thinking effort levels (per Anthropic adaptive thinking docs):
 * "max" is available on all adaptive-thinking Claude models; "xhigh" only on
 * Opus 4.7/4.8/5, Sonnet 5, Haiku 5.5, and Fable 5.
 */
export function applyClaudeFamilyRules(model: ChatModel, ctx: ProviderContext): void {
	if (idIncludesAny(model.id, MAX_EFFORT_ONLY)) mergeThinking(model, { max: "max" });
	if (idIncludesAny(model.id, XHIGH_AND_MAX_EFFORT)) mergeThinking(model, { xhigh: "xhigh", max: "max" });
	if (model.id.includes("fable-5")) mergeThinking(model, { xhigh: "xhigh", max: "max" });
	if (cannotTurnThinkingOff(model, ctx)) mergeThinking(model, { off: null });
	// Claude Opus 4.7+, Sonnet 5, and Haiku 5.5 reject temperature on every host,
	// including OpenAI-compatible gateways and Bedrock.
	if (
		idIncludesAny(model.id.toLowerCase(), TEMPERATURE_UNSUPPORTED) &&
		(model.api === "anthropic-messages" ||
			model.api === "openai-completions" ||
			model.api === "bedrock-converse-stream")
	) {
		mergeCompat(model as Model<"anthropic-messages" | "openai-completions" | "bedrock-converse-stream">, {
			supportsTemperature: false,
		});
	}
	if (model.api !== "anthropic-messages") return;
	const messagesModel = model as Model<"anthropic-messages">;
	if (isClaudeLatestAlias(model.id) || idIncludesAny(model.id, ADAPTIVE_THINKING)) {
		mergeCompat(messagesModel, { forceAdaptiveThinking: true });
	}
}

/**
 * Whether Anthropic's own models.dev entry for this Claude model lists no thinking toggle. Such
 * models reject `thinking: {type: "disabled"}` on every host (Opus 5.5, Sonnet 5.5, Fable 5.x),
 * but most other hosts' entries list no toggle on any Claude model (#12429). Hosts built from
 * models.dev name Anthropic's entry in `canonical_id`. Vercel's gateway, which has no thinking
 * metadata of its own, spells Anthropic's id dotted, `anthropic/`-prefixed, and with `-batch` or
 * `-fast` variants.
 */
function cannotTurnThinkingOff(model: ChatModel, ctx: ProviderContext): boolean {
	const canonicalId = ctx.modelsDevSource(model)?.canonicalId ?? `anthropic/${anthropicModelId(model.id)}`;
	if (!canonicalId.startsWith("anthropic/")) return false;
	const entry = ctx.sources.modelsDev.anthropic?.models?.[canonicalId.slice("anthropic/".length)];
	const options = entry && normalizeModelsDevModel(entry).reasoningOptions;
	return options !== undefined && !options.some((option) => option.type === "toggle");
}

function anthropicModelId(modelId: string): string {
	return stripPrefix(modelId)
		.replace(/[-:](?:batch|fast)$/, "")
		.replace(/(\d)\.(\d)/g, "$1-$2");
}

/** models.dev may list Opus 5.5, Sonnet 5.5, and Haiku 5.5 before their effort metadata is complete. */
export const CLAUDE_55_THINKING_LEVELS: ThinkingLevelMap = {
	minimal: null,
	low: "low",
	medium: "medium",
	high: "high",
	xhigh: "xhigh",
	max: "max",
};
