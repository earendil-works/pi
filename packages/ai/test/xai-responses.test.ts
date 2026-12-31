import { Type } from "typebox";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stream as streamOpenAICompletions } from "../src/api/openai-completions.ts";
import type { OpenAIResponsesOptions } from "../src/api/openai-responses.ts";
import { stream as streamOpenAIResponses } from "../src/api/openai-responses.ts";
import { calculateCost, getSupportedThinkingLevels } from "../src/models.ts";
import { XAI_MODELS } from "../src/providers/xai.models.ts";
import { xaiProvider } from "../src/providers/xai.ts";
import type { Context, Model, ThinkingLevel, Usage } from "../src/types.ts";
import { formatUserAgent } from "../src/utils/identity.ts";
import { normalizeContext } from "../src/utils/transcript.ts";

const PI_USER_AGENT = formatUserAgent({ client: "" });

type CapturedRequest = {
	url: string;
	headers: Headers;
	body: Record<string, unknown>;
};

function eventResponse(events: readonly unknown[]): Response {
	return new Response(`${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")}data: [DONE]\n\n`, {
		status: 200,
		headers: { "content-type": "text/event-stream" },
	});
}

function completedResponse(): Response {
	const event = {
		type: "response.completed",
		sequence_number: 0,
		response: {
			id: "resp_xai_test",
			status: "completed",
			output: [],
			usage: {
				input_tokens: 1,
				output_tokens: 1,
				total_tokens: 2,
				input_tokens_details: { cached_tokens: 0 },
			},
		},
	};
	return eventResponse([event]);
}

const customCompletionsModel: Model<"openai-completions"> = {
	id: "grok-custom",
	name: "Grok Custom",
	api: "openai-completions",
	provider: "xai",
	baseUrl: "https://api.x.ai/v1",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 128000,
	maxTokens: 16384,
};

async function captureCompletionsUserAgent(headers?: Record<string, string>): Promise<string | null> {
	let userAgent: string | null = null;
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		userAgent = new Request(input, init).headers.get("user-agent");
		const chunks = [
			{ id: "chatcmpl-ua", choices: [{ delta: { content: "ok" }, finish_reason: null, index: 0 }] },
			{
				id: "chatcmpl-ua",
				choices: [{ delta: {}, finish_reason: "stop", index: 0 }],
				usage: {
					prompt_tokens: 1,
					completion_tokens: 1,
					prompt_tokens_details: { cached_tokens: 0 },
					completion_tokens_details: { reasoning_tokens: 0 },
				},
			},
		];
		const body = `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}`).join("\n\n")}\n\ndata: [DONE]\n\n`;
		return new Response(body, {
			status: 200,
			headers: { "content-type": "text/event-stream" },
		});
	});

	const result = await streamOpenAICompletions(
		customCompletionsModel,
		normalizeContext({ messages: [{ role: "user", content: "hello", timestamp: 1 }] }),
		{ apiKey: "xai-test-token", headers },
	).result();

	expect(result.stopReason, result.errorMessage).toBe("stop");
	return userAgent;
}

async function captureRequest(
	model: Model<"openai-responses">,
	context: Context,
	options: OpenAIResponsesOptions,
): Promise<CapturedRequest> {
	let captured: CapturedRequest | undefined;
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const request = new Request(input, init);
		captured = {
			url: request.url,
			headers: request.headers,
			body: JSON.parse(await request.clone().text()) as Record<string, unknown>,
		};
		return completedResponse();
	});

	const result = await xaiProvider().stream(model, normalizeContext(context), options).result();
	expect(result.stopReason, result.errorMessage).toBe("stop");
	expect(captured).toBeDefined();
	return captured!;
}

describe("xAI Responses provider", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("excludes redundant models from the built-in catalog", () => {
		for (const modelId of ["grok-4.20-0309-non-reasoning", "grok-4.20-0309-reasoning"]) {
			expect(Object.keys(XAI_MODELS)).not.toContain(modelId);
		}
	});

	it("routes every built-in xAI model through Responses", () => {
		for (const model of Object.values(XAI_MODELS)) {
			expect(model.api, model.id).toBe("openai-responses");
		}
		expect(getSupportedThinkingLevels(XAI_MODELS["grok-4.5"])).toEqual(["low", "medium", "high", "xhigh"]);
		expect(getSupportedThinkingLevels(XAI_MODELS["grok-4.6"])).toEqual(["low", "medium", "high", "xhigh"]);
		expect(getSupportedThinkingLevels(XAI_MODELS["grok-4.7"])).toEqual(["low", "medium", "high", "xhigh"]);
		expect(getSupportedThinkingLevels(XAI_MODELS["grok-5-beta"])).toEqual(["low", "medium", "high", "max"]);
		expect(getSupportedThinkingLevels(XAI_MODELS["grok-4.3"])).toEqual(["off", "low", "medium", "high", "xhigh"]);
	});

	it("includes Grok 4.7 capabilities and long-context pricing", () => {
		expect(XAI_MODELS["grok-4.7"]).toMatchObject({
			api: "openai-responses",
			reasoning: true,
			input: ["text", "image"],
			contextWindow: 500000,
			maxTokens: 500000,
			cost: {
				input: 2,
				output: 6,
				cacheRead: 0.5,
				cacheWrite: 0,
				tiers: [
					{
						inputTokensAbove: 200000,
						input: 4,
						output: 12,
						cacheRead: 1,
						cacheWrite: 0,
					},
				],
			},
		});
	});

	it("includes Grok 5 Beta capabilities and promotional pricing", () => {
		expect(XAI_MODELS["grok-5-beta"]).toMatchObject({
			name: "Grok 5 Beta",
			api: "openai-responses",
			baseUrl: "https://api.grok.com/v1",
			reasoning: true,
			input: ["text", "image"],
			contextWindow: 576000,
			maxTokens: 128000,
			compat: { supportsLongCacheRetention: false },
			cost: {
				input: 1,
				output: 3,
				cacheRead: 0.1,
				cacheWrite: 0,
				tiers: [{ inputTokensAbove: 255999, input: 2, output: 6, cacheRead: 0.2, cacheWrite: 0 }],
			},
		});
	});

	it.each([
		{ promptTokens: 255999, multiplier: 1 },
		{ promptTokens: 256000, multiplier: 2 },
		{ promptTokens: 256001, multiplier: 2 },
	])(
		"prices all Grok 5 Beta tokens at the right tier for $promptTokens prompt tokens",
		({ promptTokens, multiplier }) => {
			const usage: Usage = {
				input: promptTokens - 100000,
				cacheRead: 100000,
				cacheWrite: 0,
				output: 1000,
				totalTokens: promptTokens + 1000,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			};
			const cost = calculateCost(XAI_MODELS["grok-5-beta"], usage);
			expect(cost.input).toBeCloseTo((usage.input / 1000000) * multiplier, 10);
			expect(cost.cacheRead).toBeCloseTo(0.01 * multiplier, 10);
			expect(cost.output).toBeCloseTo(0.003 * multiplier, 10);
			expect(cost.cacheWrite).toBe(0);
			expect(cost.total).toBeCloseTo(cost.input + cost.cacheRead + cost.output, 10);
		},
	);

	it.each<{ requested: ThinkingLevel; sent: string }>([
		{ requested: "minimal", sent: "low" },
		{ requested: "low", sent: "low" },
		{ requested: "medium", sent: "medium" },
		{ requested: "high", sent: "high" },
		{ requested: "xhigh", sent: "max" },
		{ requested: "max", sent: "max" },
	])("sends Grok 5 Beta effort $requested as $sent with its full output budget", async ({ requested, sent }) => {
		let body: Record<string, unknown> | undefined;
		const result = await xaiProvider()
			.streamSimple(
				XAI_MODELS["grok-5-beta"],
				normalizeContext({ messages: [{ role: "user", content: "hello", timestamp: 1 }] }),
				{
					apiKey: "xai-test-token",
					reasoning: requested,
					cacheRetention: "long",
					fetch: async (input, init) => {
						const request = new Request(input, init);
						expect(request.url).toBe("https://api.grok.com/v1/responses");
						expect(request.headers.get("authorization")).toBe("Bearer xai-test-token");
						body = JSON.parse(await request.text()) as Record<string, unknown>;
						return completedResponse();
					},
				},
			)
			.result();
		expect(result.stopReason, result.errorMessage).toBe("stop");
		expect(body).toMatchObject({
			model: "grok-5-beta",
			stream: true,
			store: false,
			max_output_tokens: 128000,
			reasoning: { effort: sent },
			include: ["reasoning.encrypted_content"],
		});
		expect(body).not.toHaveProperty("prompt_cache_retention");
	});

	it("preserves Grok 5 Beta image input and leaves unspecified effort to the server", async () => {
		const captured = await captureRequest(
			XAI_MODELS["grok-5-beta"],
			{
				messages: [
					{
						role: "user",
						content: [
							{ type: "text", text: "Describe this image." },
							{ type: "image", data: "aW1hZ2U=", mimeType: "image/png" },
						],
						timestamp: 1,
					},
				],
			},
			{ apiKey: "xai-test-token" },
		);
		expect(captured.body).not.toHaveProperty("reasoning");
		expect(captured.body.include).toEqual(["reasoning.encrypted_content"]);
		expect(captured.body.input).toEqual([
			{
				role: "user",
				content: [
					{ type: "input_text", text: "Describe this image." },
					{ type: "input_image", image_url: "data:image/png;base64,aW1hZ2U=", detail: "auto" },
				],
			},
		]);
	});

	it("replays Grok 5 Beta encrypted reasoning through a streamed tool-call round trip", async () => {
		const model = XAI_MODELS["grok-5-beta"];
		const reasoning = { type: "reasoning", id: "rs_grok5", summary: [], encrypted_content: "opaque-grok-reasoning" };
		const toolCall = {
			type: "function_call",
			id: "fc_grok5",
			call_id: "call_grok5",
			name: "lookup",
			arguments: '{"value":7}',
			status: "completed",
		};
		const events = [
			{ type: "response.output_item.added", output_index: 0, item: { ...reasoning, encrypted_content: null } },
			{ type: "response.output_item.done", output_index: 0, item: reasoning },
			{ type: "response.output_item.added", output_index: 1, item: { ...toolCall, arguments: "" } },
			{ type: "response.function_call_arguments.delta", output_index: 1, delta: '{"value":' },
			{ type: "response.function_call_arguments.delta", output_index: 1, delta: "7}" },
			{ type: "response.output_item.done", output_index: 1, item: toolCall },
			{
				type: "response.completed",
				response: {
					id: "resp_grok5",
					status: "completed",
					output: [reasoning, toolCall],
					usage: {
						input_tokens: 100,
						output_tokens: 30,
						total_tokens: 130,
						input_tokens_details: { cached_tokens: 20 },
						output_tokens_details: { reasoning_tokens: 25 },
					},
				},
			},
		];
		const context: Context = {
			messages: [{ role: "user", content: "Look up 7.", timestamp: 1 }],
			tools: [
				{ name: "lookup", description: "Look up a number", parameters: Type.Object({ value: Type.Number() }) },
			],
		};
		const stream = xaiProvider().stream(model, normalizeContext(context), {
			apiKey: "xai-test-token",
			fetch: async () => eventResponse(events),
		});
		const eventTypes: string[] = [];
		for await (const event of stream) eventTypes.push(event.type);
		const result = await stream.result();
		expect(result.stopReason, result.errorMessage).toBe("toolUse");
		expect(eventTypes).toContain("toolcall_delta");
		expect(result.content).toContainEqual({
			type: "toolCall",
			id: "call_grok5|fc_grok5",
			name: "lookup",
			arguments: { value: 7 },
		});
		expect(result.usage).toMatchObject({ input: 80, cacheRead: 20, output: 30, reasoning: 25, totalTokens: 130 });

		const captured = await captureRequest(
			model,
			{
				...context,
				messages: [
					...context.messages,
					result,
					{
						role: "toolResult",
						toolCallId: "call_grok5|fc_grok5",
						toolName: "lookup",
						content: [{ type: "text", text: "seven" }],
						isError: false,
						timestamp: 2,
					},
				],
			},
			{ apiKey: "xai-test-token" },
		);
		expect(captured.body.input).toEqual([
			expect.objectContaining({ role: "user" }),
			reasoning,
			toolCall,
			{ type: "function_call_output", call_id: "call_grok5", output: "seven" },
		]);
	});

	it("uses /responses with bearer auth and xAI-compatible request fields", async () => {
		const captured = await captureRequest(
			XAI_MODELS["grok-4.5"],
			{
				systemPrompt: "You are a careful coding assistant.",
				messages: [{ role: "user", content: "hello", timestamp: 1 }],
			},
			{
				apiKey: "xai-test-token",
				sessionId: "pi-session-123",
				cacheRetention: "long",
				reasoningEffort: "medium",
			},
		);

		expect(captured.url).toBe("https://api.x.ai/v1/responses");
		expect(captured.headers.get("authorization")).toBe("Bearer xai-test-token");
		expect(captured.headers.get("user-agent")).toBe(PI_USER_AGENT);
		expect(captured.headers.get("session-id")).toBe("pi-session-123");
		expect(captured.headers.get("session_id")).toBeNull();
		expect(captured.body).toMatchObject({
			model: "grok-4.5",
			store: false,
			stream: true,
			prompt_cache_key: "pi-session-123",
			reasoning: { effort: "medium" },
			include: ["reasoning.encrypted_content"],
		});
		expect(captured.body).not.toHaveProperty("prompt_cache_retention");
		expect(captured.body.input).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					role: "developer",
					content: "You are a careful coding assistant.",
				}),
			]),
		);
	});

	it("requests encrypted reasoning without an effort override", async () => {
		const captured = await captureRequest(
			XAI_MODELS["grok-4.5"],
			{ messages: [{ role: "user", content: "hello", timestamp: 1 }] },
			{ apiKey: "xai-test-token" },
		);

		expect(captured.body).toMatchObject({
			model: "grok-4.5",
			store: false,
			include: ["reasoning.encrypted_content"],
		});
		expect(captured.body).not.toHaveProperty("reasoning");
	});

	it("uses /responses for Grok 4.7 with xhigh effort and encrypted reasoning", async () => {
		const captured = await captureRequest(
			XAI_MODELS["grok-4.7"],
			{
				systemPrompt: "You are a careful coding assistant.",
				messages: [{ role: "user", content: "hello", timestamp: 1 }],
			},
			{
				apiKey: "xai-test-token",
				reasoningEffort: "xhigh",
			},
		);

		expect(captured.url).toBe("https://api.x.ai/v1/responses");
		expect(captured.body).toMatchObject({
			model: "grok-4.7",
			store: false,
			stream: true,
			reasoning: { effort: "xhigh" },
			include: ["reasoning.encrypted_content"],
		});
	});

	it("uses /responses for Grok 4.3", async () => {
		const captured = await captureRequest(
			XAI_MODELS["grok-4.3"],
			{
				messages: [{ role: "user", content: "hello", timestamp: 1 }],
			},
			{
				apiKey: "xai-test-token",
				reasoningEffort: "low",
			},
		);

		expect(captured.url).toBe("https://api.x.ai/v1/responses");
		expect(captured.body).toMatchObject({
			model: "grok-4.3",
			store: false,
			include: ["reasoning.encrypted_content"],
			reasoning: { effort: "low" },
		});
	});

	it("uses pi's User-Agent by default for Responses requests", async () => {
		let userAgent: string | null = null;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			userAgent = new Request(input, init).headers.get("user-agent");
			return completedResponse();
		});

		const openaiModel: Model<"openai-responses"> = {
			...XAI_MODELS["grok-4.5"],
			provider: "openai",
			baseUrl: "https://api.openai.com/v1",
		};
		const result = await streamOpenAIResponses(
			openaiModel,
			normalizeContext({ messages: [{ role: "user", content: "hello", timestamp: 1 }] }),
			{ apiKey: "test-token" },
		).result();

		expect(result.stopReason, result.errorMessage).toBe("stop");
		expect(userAgent).toBe(PI_USER_AGENT);
	});

	it("lets explicit headers override the default Responses User-Agent", async () => {
		const captured = await captureRequest(
			XAI_MODELS["grok-4.5"],
			{ messages: [{ role: "user", content: "hello", timestamp: 1 }] },
			{ apiKey: "xai-test-token", headers: { "User-Agent": "custom-agent" } },
		);

		expect(captured.headers.get("user-agent")).toBe("custom-agent");
	});

	it("uses pi's User-Agent by default for Completions requests", async () => {
		expect(await captureCompletionsUserAgent()).toBe(PI_USER_AGENT);
	});

	it("lets explicit headers override the default Completions User-Agent", async () => {
		expect(await captureCompletionsUserAgent({ "User-Agent": "custom-agent" })).toBe("custom-agent");
	});
});
