/**
 * Google Interactions API on the Google AI Ultra plan: `POST <baseUrl>/interactions:createPerUserQuota`, with
 * the OAuth access token in the `Authorization` header (set by the provider's auth).
 *
 * Stateless requests send `store: false` and the full conversation as typed steps (`user_input`, `thought`,
 * `function_call`, `function_result`, `model_output`). Session requests (`options.sessionId` with cache retention
 * enabled and `disableContinuation` unset) send `store: true` and continue subsequent turns with
 * `previous_interaction_id` and only the new steps so Google routes follow-up turns back to the shard holding the
 * session's prefix cache. The response is an SSE stream of step events (`step.start`, `step.delta`, `step.stop`)
 * closed by `interaction.completed`.
 */

import type { Interactions } from "@google/genai";
import { calculateCost, clampThinkingLevel } from "../models.ts";
import { registerSessionResourceCleanup } from "../session-resources.ts";
import type {
	AssistantMessage,
	AssistantMessageEvent,
	CacheRetention,
	ImageContent,
	Model,
	ProviderEnv,
	SimpleStreamOptions,
	StopReason,
	StreamFunction,
	StreamOptions,
	TextContent,
	TranscriptContext,
} from "../types.ts";
import { appendAssistantMessageDiagnostic } from "../utils/diagnostics.ts";
import { formatProviderError, normalizeProviderError } from "../utils/error-body.ts";
import { AssistantMessageEventStream } from "../utils/event-stream.ts";
import { headersToRecord, providerHeadersToRecord } from "../utils/headers.ts";
import { getIdentityHeaders } from "../utils/identity.ts";
import { parseToolCallArguments } from "../utils/json-parse.ts";
import { getProviderEnvValue } from "../utils/provider-env.ts";
import { retryProviderRequest } from "../utils/provider-retry.ts";
import { sanitizeSurrogates } from "../utils/sanitize-unicode.ts";
import { SseDecoder } from "../utils/sse.ts";
import { ToolCallArgumentsStream } from "../utils/streaming-json.ts";
import { getSystemMessageText } from "../utils/text.ts";
import {
	collapseSystemMessages,
	getCurrentTools,
	getInitialSystemMessage,
	withoutInitialSystemMessage,
} from "../utils/transcript.ts";
import { getJsonSchemaToolParameters } from "./constrained-sampling.ts";
import { classifyGoogleInteractionsError } from "./google-interactions-errors.ts";
import { type ResolvedGoogleThinkingLevel, resolveGoogleThinkingLevel } from "./google-shared.ts";
import { buildBaseOptions } from "./simple-options.ts";
import { transformMessages } from "./transform-messages.ts";

export interface GoogleInteractionsOptions extends StreamOptions {
	toolChoice?: "auto" | "none" | "any";
	/** Sent as `generation_config.thinking_level`; omitted means the model default. */
	thinkingLevel?: ResolvedGoogleThinkingLevel;
}

type Step = Interactions.Step;
type SseEvent = Interactions.InteractionSSEEvent;
type InteractionRequest = {
	model: string;
	store: boolean;
	stream: true;
	input: Step[];
	previous_interaction_id?: string;
	system_instruction?: string;
	tools?: Interactions.Tool[];
	generation_config?: Interactions.GenerationConfig;
};

interface InteractionContinuationEntry {
	provider: string;
	baseUrl: string;
	model: string;
	/** Steps sent in the last full request plus the converted assistant reply. */
	steps: readonly Step[];
	/** Id of the stored interaction to continue from. */
	interactionId: string;
}

interface PreparedInteractionRequest {
	sessionId: string;
	continuedInteractionId: string | undefined;
	body: InteractionRequest;
}

const interactionState = new Map<string, InteractionContinuationEntry>();
const MAX_INTERACTION_STATE_ENTRIES = 256;

function setInteractionState(sessionId: string, entry: InteractionContinuationEntry): void {
	interactionState.delete(sessionId);
	interactionState.set(sessionId, entry);
	if (interactionState.size > MAX_INTERACTION_STATE_ENTRIES) {
		const oldest = interactionState.keys().next().value;
		if (oldest !== undefined) interactionState.delete(oldest);
	}
}

function evictInteractionState(sessionId: string, interactionId: string): void {
	if (interactionState.get(sessionId)?.interactionId === interactionId) {
		interactionState.delete(sessionId);
	}
}

registerSessionResourceCleanup((sessionId) => {
	if (sessionId) interactionState.delete(sessionId);
	else interactionState.clear();
});

function resolveCacheRetention(cacheRetention?: CacheRetention, env?: ProviderEnv): CacheRetention {
	if (cacheRetention) return cacheRetention;
	if (getProviderEnvValue("PI_CACHE_RETENTION", env) === "long") return "long";
	return "short";
}

function valuesEqual(left: unknown, right: unknown): boolean {
	if (Object.is(left, right)) return true;
	if (typeof left !== "object" || left === null || typeof right !== "object" || right === null) return false;
	if (Array.isArray(left) || Array.isArray(right)) {
		if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
		for (let i = 0; i < left.length; i++) {
			if (!valuesEqual(left[i], right[i])) return false;
		}
		return true;
	}
	const leftRecord = left as Record<string, unknown>;
	const rightRecord = right as Record<string, unknown>;
	const leftKeys = Object.keys(leftRecord).filter((key) => leftRecord[key] !== undefined);
	const rightKeys = Object.keys(rightRecord).filter((key) => rightRecord[key] !== undefined);
	if (leftKeys.length !== rightKeys.length) return false;
	for (const key of leftKeys) {
		if (!Object.hasOwn(rightRecord, key) || !valuesEqual(leftRecord[key], rightRecord[key])) return false;
	}
	return true;
}

function prefixStepsMatch(prefix: readonly Step[], candidate: readonly Step[]): boolean {
	if (candidate.length <= prefix.length) return false;
	for (let i = 0; i < prefix.length; i++) {
		if (!valuesEqual(prefix[i], candidate[i])) return false;
	}
	return true;
}

function prepareInteractionRequest(
	model: Model<"google-interactions">,
	sessionId: string,
	request: InteractionRequest,
): PreparedInteractionRequest {
	const state = interactionState.get(sessionId);
	if (
		state !== undefined &&
		state.provider === model.provider &&
		state.baseUrl === model.baseUrl &&
		state.model === request.model &&
		prefixStepsMatch(state.steps, request.input)
	) {
		const delta = request.input.slice(state.steps.length);
		const firstDelta = delta[0];
		if (firstDelta.type === "user_input" || firstDelta.type === "function_result") {
			return {
				sessionId,
				continuedInteractionId: state.interactionId,
				body: {
					...request,
					input: delta,
					previous_interaction_id: state.interactionId,
				},
			};
		}
	}
	return { sessionId, continuedInteractionId: undefined, body: request };
}

function isContinuablePayload(payload: unknown): payload is InteractionRequest {
	if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return false;
	const candidate = payload as Record<string, unknown>;
	return (
		typeof candidate.model === "string" &&
		candidate.store === true &&
		candidate.stream === true &&
		Array.isArray(candidate.input) &&
		candidate.previous_interaction_id === undefined
	);
}

/**
 * HTTP failure that `retryProviderRequest` may retry, deciding by `status` and `headers`. Final failures are thrown
 * as plain errors. No `body` field, so `normalizeProviderError` keeps the readable message.
 */
class GoogleInteractionsResponseError extends Error {
	readonly status: number;
	readonly headers: Headers;

	constructor(status: number, headers: Headers, message: string) {
		super(message);
		this.name = "GoogleInteractionsResponseError";
		this.status = status;
		this.headers = headers;
	}
}

export const stream: StreamFunction<"google-interactions", GoogleInteractionsOptions> = (
	model: Model<"google-interactions">,
	context: TranscriptContext,
	options?: GoogleInteractionsOptions,
): AssistantMessageEventStream => {
	const eventStream = new AssistantMessageEventStream();

	void (async () => {
		const output: AssistantMessage = {
			role: "assistant",
			content: [],
			api: model.api,
			provider: model.provider,
			model: model.id,
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			stopReason: "pending",
			timestamp: Date.now(),
		};

		try {
			const hasAuthorization = Object.keys(options?.headers ?? {}).some(
				(name) => name.toLowerCase() === "authorization",
			);
			if (!hasAuthorization) throw new Error(`No credentials for provider: ${model.provider}`);
			const url = `${model.baseUrl.replace(/\/+$/u, "")}/interactions:createPerUserQuota`;
			const continuationSessionId =
				options?.sessionId !== undefined &&
				options?.disableContinuation !== true &&
				resolveCacheRetention(options?.cacheRetention, options?.env) !== "none"
					? options.sessionId
					: undefined;
			let payload: unknown = buildRequest(model, context, options, continuationSessionId !== undefined);
			const nextPayload = await options?.onPayload?.(payload, model);
			if (nextPayload !== undefined) payload = nextPayload;

			const send = (wirePayload: unknown, continuedFrom?: { sessionId: string; interactionId: string }) =>
				retryProviderRequest(
					async () => {
						// `timeoutMs` covers only the wait for the response headers, as in the other APIs: turns can stream for
						// many minutes, and stalls in the body are left to the HTTP client's idle timeout. The caller's signal
						// stays attached so an abort still stops the stream.
						const timeoutMs = options?.timeoutMs;
						const headerTimeout = new AbortController();
						const timer =
							timeoutMs !== undefined && timeoutMs > 0
								? setTimeout(
										() =>
											headerTimeout.abort(
												new Error(`Google response headers timed out after ${timeoutMs}ms`),
											),
										timeoutMs,
									)
								: undefined;
						const signal = options?.signal
							? AbortSignal.any([options.signal, headerTimeout.signal])
							: headerTimeout.signal;
						let res: Response;
						try {
							res = await (options?.fetch ?? globalThis.fetch)(url, {
								method: "POST",
								headers: providerHeadersToRecord(
									getIdentityHeaders(model, options?.identity),
									{ accept: "text/event-stream", "content-type": "application/json" },
									options?.headers,
								),
								body: JSON.stringify(wirePayload),
								signal,
							});
						} finally {
							clearTimeout(timer);
						}
						if (continuedFrom && (res.status === 400 || res.status === 404 || res.status === 410)) {
							evictInteractionState(continuedFrom.sessionId, continuedFrom.interactionId);
						}
						await options?.onResponse?.({ status: res.status, headers: headersToRecord(res.headers) }, model);
						if (!res.ok) {
							const { status, headers } = res;
							const error = classifyGoogleInteractionsError({
								status,
								headers,
								body: await res.text(),
								modelId: model.id,
							});
							throw error.final
								? new Error(error.message)
								: new GoogleInteractionsResponseError(status, headers, error.message);
						}
						return res;
					},
					{ maxRetries: options?.maxRetries, maxRetryDelayMs: options?.maxRetryDelayMs, signal: options?.signal },
				);

			let fullRequest: InteractionRequest | undefined;
			let prepared: PreparedInteractionRequest | undefined;
			if (continuationSessionId !== undefined && isContinuablePayload(payload)) {
				fullRequest = payload;
				prepared = prepareInteractionRequest(model, continuationSessionId, fullRequest);
			}

			let response: Response;
			if (prepared && fullRequest) {
				try {
					response = await send(
						prepared.body,
						prepared.continuedInteractionId
							? { sessionId: prepared.sessionId, interactionId: prepared.continuedInteractionId }
							: undefined,
					);
				} catch (error) {
					const rejectedContinuation =
						prepared.continuedInteractionId !== undefined &&
						error instanceof GoogleInteractionsResponseError &&
						(error.status === 400 || error.status === 404 || error.status === 410);
					if (!rejectedContinuation || options?.signal?.aborted || options?.maxRetries === 0) throw error;
					appendAssistantMessageDiagnostic(output, {
						type: "google_interactions_continuation_fallback",
						timestamp: Date.now(),
						error: { message: error.message },
						details: { status: error.status },
					});
					prepared = { sessionId: prepared.sessionId, continuedInteractionId: undefined, body: fullRequest };
					response = await send(fullRequest);
				}
			} else {
				response = await send(payload);
			}
			if (!response.body) throw new Error(`${model.provider} response has no body`);

			eventStream.push({ type: "start", partial: output });
			const converter = new StepConverter(model, output, (event) => eventStream.push(event));
			for await (const event of readSseEvents(response.body)) {
				await options?.onProviderStreamEvent?.(event, model);
				converter.handle(event);
				if (converter.status !== undefined) break;
			}

			if (options?.signal?.aborted) throw new Error("Request was aborted");
			// A stream that closes before interaction.completed is an interrupted turn, not a short answer.
			if (converter.status === undefined) throw new Error("Google stream ended before interaction.completed");
			output.rawStopReason = converter.status;
			const reason = mapStatus(converter.status);
			if (reason === "error") throw new Error(`Interaction ended with status ${converter.status}`);
			output.stopReason = reason;
			if (prepared && fullRequest) {
				recordInteractionReply(model, prepared.sessionId, fullRequest, output);
			}

			eventStream.push({ type: "done", reason, message: output });
			eventStream.end();
		} catch (error) {
			output.stopReason = options?.signal?.aborted ? "aborted" : "error";
			output.errorMessage = formatProviderError(normalizeProviderError(error));
			eventStream.push({ type: "error", reason: output.stopReason, error: output });
			eventStream.end();
		}
	})();

	return eventStream;
};

export const streamSimple: StreamFunction<"google-interactions", SimpleStreamOptions> = (
	model: Model<"google-interactions">,
	context: TranscriptContext,
	options?: SimpleStreamOptions,
): AssistantMessageEventStream => {
	const base = { ...buildBaseOptions(model, context, options), toolChoice: options?.toolChoice };
	// Gemini 4 models cannot turn thinking off; clamping picks the nearest supported level.
	const level = clampThinkingLevel(model, options?.reasoning ?? "off");
	if (level === "off") return stream(model, context, base);
	return stream(model, context, { ...base, thinkingLevel: resolveGoogleThinkingLevel(model, level) });
};

function buildRequest(
	model: Model<"google-interactions">,
	context: TranscriptContext,
	options: GoogleInteractionsOptions | undefined,
	store: boolean,
): InteractionRequest {
	const normalized = collapseSystemMessages(context);
	const systemMessage = getInitialSystemMessage(normalized.messages);
	const systemInstruction = systemMessage ? getSystemMessageText(systemMessage) : "";
	const tools = getCurrentTools(normalized.messages);

	const generationConfig: Interactions.GenerationConfig = {};
	if (options?.thinkingLevel) {
		generationConfig.thinking_level = options.thinkingLevel;
		generationConfig.thinking_summaries = "auto";
	}
	if (options?.maxTokens !== undefined) generationConfig.max_output_tokens = options.maxTokens;
	if (tools.length > 0 && options?.toolChoice) generationConfig.tool_choice = options.toolChoice;

	return {
		model: model.id,
		store,
		stream: true,
		...(systemInstruction && { system_instruction: sanitizeSurrogates(systemInstruction) }),
		...(tools.length > 0 && {
			tools: tools.map((tool) => ({
				type: "function",
				name: tool.name,
				description: tool.description,
				parameters: getJsonSchemaToolParameters(tool, false),
			})),
		}),
		...(Object.keys(generationConfig).length > 0 && { generation_config: generationConfig }),
		input: convertMessages(model, normalized),
	};
}

/** Signature value Google documents for replaying function calls the model did not sign. */
const SKIP_THOUGHT_SIGNATURE = "skip_thought_signature_validator";

function appendAssistantSteps(steps: Step[], message: AssistantMessage): void {
	// transformMessages already dropped thinking and tool-call signatures from other models.
	let signed = false;
	for (const block of message.content) {
		if (block.type === "thinking") {
			signed ||= Boolean(block.thinkingSignature);
			steps.push({
				type: "thought",
				...(block.thinkingSignature && { signature: block.thinkingSignature }),
				...(block.thinking.trim() && {
					summary: [{ type: "text", text: sanitizeSurrogates(block.thinking) }],
				}),
			});
		} else if (block.type === "text") {
			if (!block.text) continue;
			const previous = steps.at(-1);
			const text = { type: "text" as const, text: sanitizeSurrogates(block.text) };
			if (previous?.type === "model_output") previous.content = [...(previous.content ?? []), text];
			else steps.push({ type: "model_output", content: [text] });
		} else if (block.type === "toolCall") {
			// Gemini rejects function calls of the current turn without a signed thought step before them, e.g.
			// after switching from another model mid tool loop. Google's sentinel skips the check.
			if (!signed) {
				steps.push({ type: "thought", signature: SKIP_THOUGHT_SIGNATURE });
				signed = true;
			}
			steps.push({ type: "function_call", id: block.id, name: block.name, arguments: block.arguments });
		}
	}
}

function recordInteractionReply(
	model: Model<"google-interactions">,
	sessionId: string,
	fullRequest: InteractionRequest,
	output: AssistantMessage,
): void {
	if (!output.responseId) return;
	// Convert the reply like the next request will, keeping only the assistant message
	// (transformMessages adds placeholder results for trailing tool calls).
	const replySteps: Step[] = [];
	for (const message of transformMessages([output], model)) {
		if (message.role === "assistant") appendAssistantSteps(replySteps, message);
	}
	setInteractionState(sessionId, {
		provider: model.provider,
		baseUrl: model.baseUrl,
		model: fullRequest.model,
		steps: [...fullRequest.input, ...replySteps],
		interactionId: output.responseId,
	});
}

/** Convert the transcript to Interactions steps. Signed thought steps are kept only for the same model. */
function convertMessages(model: Model<"google-interactions">, context: TranscriptContext): Step[] {
	const messages = transformMessages(withoutInitialSystemMessage(context.messages), model);
	const steps: Step[] = [];

	for (const message of messages) {
		if (message.role === "user") {
			const content =
				typeof message.content === "string"
					? [{ type: "text" as const, text: sanitizeSurrogates(message.content) }]
					: message.content.map(convertContent);
			if (content.length > 0) steps.push({ type: "user_input", content });
		} else if (message.role === "assistant") {
			appendAssistantSteps(steps, message);
		} else if (message.role === "toolResult") {
			// transformMessages already replaced images when the model does not support them.
			const images = message.content.filter((c): c is ImageContent => c.type === "image");
			const text = message.content
				.filter((c): c is TextContent => c.type === "text")
				.map((c) => c.text)
				.join("\n");
			steps.push({
				type: "function_result",
				call_id: message.toolCallId,
				name: message.toolName,
				result:
					images.length > 0
						? [
								...(text ? [{ type: "text" as const, text: sanitizeSurrogates(text) }] : []),
								...images.map(convertContent),
							]
						: sanitizeSurrogates(text),
				...(message.isError && { is_error: true }),
			});
		}
	}
	return steps;
}

function convertContent(content: TextContent | ImageContent): Interactions.TextContent | Interactions.ImageContent {
	return content.type === "text"
		? { type: "text", text: sanitizeSurrogates(content.text) }
		: { type: "image", mime_type: content.mimeType, data: content.data };
}

/** Builds the assistant message from step events and emits pi stream events. */
class StepConverter {
	/** Final interaction status, set by `interaction.completed`. */
	status: string | undefined;
	private readonly model: Model<"google-interactions">;
	private readonly output: AssistantMessage;
	private readonly emit: (event: AssistantMessageEvent) => void;
	/** Content index of each open step, keyed by the step index on the wire. */
	private readonly blocks = new Map<number, number>();
	private readonly toolArguments = new Map<number, ToolCallArgumentsStream>();

	constructor(
		model: Model<"google-interactions">,
		output: AssistantMessage,
		emit: (event: AssistantMessageEvent) => void,
	) {
		this.model = model;
		this.output = output;
		this.emit = emit;
	}

	handle(event: SseEvent): void {
		switch (event.event_type) {
			case "step.start":
				this.start(event.index, event.step);
				break;
			case "step.delta":
				this.delta(event.index, event.delta);
				break;
			case "step.stop":
				this.stop(event.index);
				break;
			case "interaction.completed": {
				const { status, usage, id } = event.interaction;
				this.output.responseId ||= id;
				if (usage) this.setUsage(usage);
				this.status = status;
				break;
			}
			case "error":
				throw new Error(event.error?.message ?? "Google stream error");
		}
	}

	private start(index: number, step: Step): void {
		const content = this.output.content;
		if (step.type === "thought") {
			content.push({ type: "thinking", thinking: "", ...(step.signature && { thinkingSignature: step.signature }) });
			this.blocks.set(index, content.length - 1);
			this.emit({ type: "thinking_start", contentIndex: content.length - 1, partial: this.output });
		} else if (step.type === "model_output") {
			content.push({ type: "text", text: "" });
			this.blocks.set(index, content.length - 1);
			this.emit({ type: "text_start", contentIndex: content.length - 1, partial: this.output });
		} else if (step.type === "function_call") {
			content.push({ type: "toolCall", id: step.id, name: step.name, arguments: {} });
			this.blocks.set(index, content.length - 1);
			this.toolArguments.set(index, new ToolCallArgumentsStream());
			this.emit({ type: "toolcall_start", contentIndex: content.length - 1, partial: this.output });
		}
		// Server-side tool steps (code execution, URL context, search) are not sent and not shown yet.
	}

	private delta(index: number, delta: Interactions.StepDelta["delta"]): void {
		const contentIndex = this.blocks.get(index);
		if (contentIndex === undefined) return;
		const block = this.output.content[contentIndex];
		if (delta.type === "text" && block.type === "text") {
			block.text += delta.text;
			this.emit({ type: "text_delta", contentIndex, delta: delta.text, partial: this.output });
		} else if (delta.type === "thought_summary" && block.type === "thinking") {
			const text = delta.content?.type === "text" ? delta.content.text : "";
			if (!text) return;
			block.thinking += text;
			this.emit({ type: "thinking_delta", contentIndex, delta: text, partial: this.output });
		} else if (delta.type === "thought_signature" && block.type === "thinking") {
			block.thinkingSignature = (block.thinkingSignature ?? "") + (delta.signature ?? "");
		} else if (delta.type === "arguments_delta" && block.type === "toolCall") {
			const args = this.toolArguments.get(index);
			if (!args || !delta.arguments) return;
			block.arguments = args.append(delta.arguments);
			this.emit({ type: "toolcall_delta", contentIndex, delta: delta.arguments, partial: this.output });
		}
	}

	private stop(index: number): void {
		const contentIndex = this.blocks.get(index);
		if (contentIndex === undefined) return;
		this.blocks.delete(index);
		const block = this.output.content[contentIndex];
		if (block.type === "text") {
			this.emit({ type: "text_end", contentIndex, content: block.text, partial: this.output });
		} else if (block.type === "thinking") {
			this.emit({ type: "thinking_end", contentIndex, content: block.thinking, partial: this.output });
		} else if (block.type === "toolCall") {
			const args = this.toolArguments.get(index);
			this.toolArguments.delete(index);
			Object.assign(block, parseToolCallArguments(args?.text));
			this.emit({ type: "toolcall_end", contentIndex, toolCall: block, partial: this.output });
		}
	}

	private setUsage(usage: Interactions.Usage): void {
		const cached = usage.total_cached_tokens ?? 0;
		const thought = usage.total_thought_tokens ?? 0;
		this.output.usage = {
			input: (usage.total_input_tokens ?? 0) - cached,
			output: (usage.total_output_tokens ?? 0) + thought,
			cacheRead: cached,
			cacheWrite: 0,
			reasoning: thought,
			totalTokens: usage.total_tokens ?? 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		};
		calculateCost(this.model, this.output.usage);
	}
}

function mapStatus(status: string): Extract<StopReason, "stop" | "toolUse" | "length" | "error"> {
	switch (status) {
		case "completed":
			return "stop";
		case "requires_action":
			return "toolUse";
		case "incomplete":
			return "length";
		default:
			return "error";
	}
}

async function* readSseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
	const reader = body.getReader();
	const sse = new SseDecoder();
	try {
		while (true) {
			const { done, value } = await reader.read();
			for (const { data } of done ? sse.end() : sse.push(value)) {
				// Google sends `[DONE]` after `interaction.completed`.
				if (data && data !== "[DONE]") yield JSON.parse(data) as SseEvent;
			}
			if (done) break;
		}
	} finally {
		reader.releaseLock();
	}
}
