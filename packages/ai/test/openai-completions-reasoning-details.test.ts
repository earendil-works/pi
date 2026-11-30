import { Type } from "typebox";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { stream as streamOpenAICompletions } from "../src/api/openai-completions.ts";
import type { AssistantMessage, Model, Tool } from "../src/types.ts";
import { normalizeContext } from "../src/utils/transcript.ts";

const mockState = vi.hoisted(() => ({
	chunkSets: [] as unknown[][],
	payloads: [] as unknown[],
}));

vi.mock("openai", () => {
	class FakeOpenAI {
		chat = {
			completions: {
				create: (payload: unknown) => {
					mockState.payloads.push(payload);
					const chunks = mockState.chunkSets.shift() ?? [];
					const stream = {
						async *[Symbol.asyncIterator]() {
							for (const chunk of chunks) {
								yield chunk;
							}
						},
					};
					const result = Promise.resolve(stream) as Promise<typeof stream> & {
						withResponse: () => Promise<{ data: typeof stream; response: { status: number; headers: Headers } }>;
					};
					result.withResponse = async () => ({
						data: stream,
						response: { status: 200, headers: new Headers() },
					});
					return result;
				},
			},
		};
	}
	return { default: FakeOpenAI };
});

const reasoningDetail = { type: "reasoning.encrypted", id: "call_1", data: "encrypted-signature" };
const signedReasoningTextDetail = {
	type: "reasoning.text",
	text: "I should call the read tool.",
	signature: "sha256:signed-text",
	id: "reasoning-text-1",
	format: "anthropic-claude-v1",
	index: 0,
};
const reasoningSummaryDetail = {
	type: "reasoning.summary",
	summary: "Decided to inspect the requested file.",
	id: "reasoning-summary-1",
	format: "anthropic-claude-v1",
	index: 1,
};
const readTool: Tool = {
	name: "read",
	description: "Read a file",
	parameters: Type.Object({ path: Type.String() }),
};

function model(): Model<"openai-completions"> {
	return {
		id: "google/gemini-test",
		name: "Gemini Test",
		api: "openai-completions",
		provider: "openrouter",
		baseUrl: "https://openrouter.ai/api/v1",
		reasoning: true,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 100_000,
		maxTokens: 4096,
	};
}

function chunk(delta: Record<string, unknown>, finishReason: string | null = null): unknown {
	return {
		id: "chatcmpl-test",
		model: "google/gemini-test",
		choices: [{ index: 0, delta, finish_reason: finishReason }],
	};
}

function toolCallChunk(): unknown {
	return chunk({
		tool_calls: [
			{
				index: 0,
				id: "call_1",
				type: "function",
				function: { name: "read", arguments: '{"path":"README.md"}' },
			},
		],
	});
}

async function runOpenAICompletionsStream(messages: AssistantMessage[] = []): Promise<AssistantMessage> {
	return await streamOpenAICompletions(model(), normalizeContext({ messages, tools: [readTool] }), {
		apiKey: "test",
	}).result();
}

function getAssistantPayload(payload: unknown): { reasoning?: unknown; reasoning_details?: unknown } | undefined {
	const messages = (
		payload as { messages?: Array<{ role?: string; reasoning?: unknown; reasoning_details?: unknown }> }
	).messages;
	return messages?.find((message) => message.role === "assistant");
}

describe("openai-completions reasoning_details streaming", () => {
	beforeEach(() => {
		mockState.chunkSets = [];
		mockState.payloads = [];
	});

	it("preserves reasoning_details in the thinking signature", async () => {
		mockState.chunkSets = [
			[chunk({ reasoning_details: [reasoningDetail] }), toolCallChunk(), chunk({}, "tool_calls")],
			[chunk({ content: "ok" }), chunk({}, "stop")],
		];

		const assistantMessage = await runOpenAICompletionsStream();
		const thinking = assistantMessage.content.find((block) => block.type === "thinking");
		expect(thinking).toEqual({
			type: "thinking",
			thinking: "",
			thinkingSignature: JSON.stringify([reasoningDetail]),
		});
		const toolCall = assistantMessage.content.find((block) => block.type === "toolCall");
		expect(toolCall).toEqual({
			type: "toolCall",
			id: "call_1",
			name: "read",
			arguments: { path: "README.md" },
		});

		await runOpenAICompletionsStream([assistantMessage]);

		expect(getAssistantPayload(mockState.payloads[1])?.reasoning_details).toEqual([reasoningDetail]);
	});

	it("falls back to encrypted tool-call signatures for older stored assistant messages", async () => {
		mockState.chunkSets = [
			[chunk({ reasoning_details: [reasoningDetail] }), toolCallChunk(), chunk({}, "tool_calls")],
			[chunk({ content: "ok" }), chunk({}, "stop")],
		];

		const assistantMessage = await runOpenAICompletionsStream();
		assistantMessage.content = assistantMessage.content.filter((block) => block.type !== "thinking");
		const toolCall = assistantMessage.content.find((block) => block.type === "toolCall");
		if (!toolCall || toolCall.type !== "toolCall") throw new Error("Expected tool call");
		toolCall.thoughtSignature = JSON.stringify(reasoningDetail);

		await runOpenAICompletionsStream([assistantMessage]);

		expect(getAssistantPayload(mockState.payloads[1])?.reasoning_details).toEqual([reasoningDetail]);
	});

	it("preserves signed text and summary reasoning_details in their original sequence", async () => {
		mockState.chunkSets = [
			[
				chunk({ reasoning: signedReasoningTextDetail.text, reasoning_details: [signedReasoningTextDetail] }),
				chunk({ reasoning_details: [reasoningDetail, reasoningSummaryDetail] }),
				toolCallChunk(),
				chunk({}, "tool_calls"),
			],
			[chunk({ content: "ok" }), chunk({}, "stop")],
		];

		const assistantMessage = await runOpenAICompletionsStream();
		const expectedReasoningDetails = [signedReasoningTextDetail, reasoningDetail, reasoningSummaryDetail];
		const thinking = assistantMessage.content.find((block) => block.type === "thinking");
		expect(thinking).toEqual({
			type: "thinking",
			thinking: signedReasoningTextDetail.text,
			thinkingSignature: JSON.stringify(expectedReasoningDetails),
		});

		await runOpenAICompletionsStream([assistantMessage]);

		const payload = getAssistantPayload(mockState.payloads[1]);
		expect(payload?.reasoning_details).toEqual(expectedReasoningDetails);
		expect(payload?.reasoning).toBeUndefined();
	});

	it("merges consecutive text and summary reasoning_details deltas before replay", async () => {
		const textDelta = { type: "reasoning.text", text: "The", index: 0 };
		const textDeltaWithSignature = {
			type: "reasoning.text",
			text: " user wants the time.",
			signature: "sha256:text-signature",
			format: "openai-responses-v1",
			index: 0,
		};
		const summaryDelta = { type: "reasoning.summary", summary: "Looked", index: 0 };
		const summaryDeltaWithFormat = {
			type: "reasoning.summary",
			summary: " up time.",
			format: "openai-responses-v1",
			index: 0,
		};
		const laterSummaryDelta = {
			type: "reasoning.summary",
			summary: "After encrypted block.",
			format: "openai-responses-v1",
			index: 0,
		};
		const expectedReasoningDetails = [
			{
				type: "reasoning.text",
				text: "The user wants the time.",
				index: 0,
				signature: "sha256:text-signature",
				format: "openai-responses-v1",
			},
			{
				type: "reasoning.summary",
				summary: "Looked up time.",
				index: 0,
				format: "openai-responses-v1",
			},
			reasoningDetail,
			laterSummaryDelta,
		];

		mockState.chunkSets = [
			[
				chunk({ reasoning_details: [textDelta] }),
				chunk({ reasoning_details: [textDeltaWithSignature] }),
				chunk({ reasoning_details: [summaryDelta] }),
				chunk({ reasoning_details: [summaryDeltaWithFormat] }),
				chunk({ reasoning_details: [reasoningDetail] }),
				chunk({ reasoning_details: [laterSummaryDelta] }),
				toolCallChunk(),
				chunk({}, "tool_calls"),
			],
			[chunk({ content: "ok" }), chunk({}, "stop")],
		];

		const assistantMessage = await runOpenAICompletionsStream();
		const thinking = assistantMessage.content.find((block) => block.type === "thinking");
		expect(thinking).toEqual({
			type: "thinking",
			thinking: "",
			thinkingSignature: JSON.stringify(expectedReasoningDetails),
		});

		await runOpenAICompletionsStream([assistantMessage]);

		expect(getAssistantPayload(mockState.payloads[1])?.reasoning_details).toEqual(expectedReasoningDetails);
	});

	// https://github.com/earendil-works/pi/issues/9534
	it("preserves a signature delivered in a text-less reasoning.text delta", async () => {
		const textDelta = { type: "reasoning.text", text: "I should call the read tool.", index: 0 };
		const signatureOnlyDelta = {
			type: "reasoning.text",
			signature: "sha256:late-signature",
			format: "anthropic-claude-v1",
			index: 0,
		};
		const expectedReasoningDetails = [
			{
				type: "reasoning.text",
				text: "I should call the read tool.",
				index: 0,
				signature: "sha256:late-signature",
				format: "anthropic-claude-v1",
			},
		];

		mockState.chunkSets = [
			[
				chunk({ reasoning_details: [textDelta] }),
				chunk({ reasoning_details: [signatureOnlyDelta] }),
				toolCallChunk(),
				chunk({}, "tool_calls"),
			],
			[chunk({ content: "ok" }), chunk({}, "stop")],
		];

		const assistantMessage = await runOpenAICompletionsStream();
		const thinking = assistantMessage.content.find((block) => block.type === "thinking");
		expect(thinking).toEqual({
			type: "thinking",
			thinking: "",
			thinkingSignature: JSON.stringify(expectedReasoningDetails),
		});

		await runOpenAICompletionsStream([assistantMessage]);

		expect(getAssistantPayload(mockState.payloads[1])?.reasoning_details).toEqual(expectedReasoningDetails);
	});

	// https://github.com/earendil-works/pi/issues/9534
	it("normalizes standalone signature-only reasoning.text deltas with null or missing text", async () => {
		const signatureOnlyDelta = {
			type: "reasoning.text",
			text: null,
			signature: "sha256:standalone-signature",
			format: "anthropic-claude-v1",
			index: 0,
		};
		const expectedReasoningDetails = [
			{
				type: "reasoning.text",
				text: "",
				signature: "sha256:standalone-signature",
				format: "anthropic-claude-v1",
				index: 0,
			},
		];

		mockState.chunkSets = [
			[chunk({ reasoning_details: [signatureOnlyDelta] }), toolCallChunk(), chunk({}, "tool_calls")],
			[chunk({ content: "ok" }), chunk({}, "stop")],
		];

		const assistantMessage = await runOpenAICompletionsStream();
		await runOpenAICompletionsStream([assistantMessage]);

		expect(getAssistantPayload(mockState.payloads[1])?.reasoning_details).toEqual(expectedReasoningDetails);
	});

	// https://github.com/earendil-works/pi/issues/12615
	it("keeps reasoning.text entries with different indexes separate so both signatures survive", async () => {
		const expectedReasoningDetails = [
			{
				type: "reasoning.text",
				index: 0,
				text: "",
				signature: "S0",
				format: "anthropic-claude-v1",
			},
			{
				type: "reasoning.text",
				index: 1,
				text: "Checking the calendar.",
				signature: "S1",
				format: "anthropic-claude-v1",
			},
		];

		mockState.chunkSets = [
			[
				chunk({
					reasoning_details: [
						{ type: "reasoning.text", index: 0, text: "", signature: "S0", format: "anthropic-claude-v1" },
					],
				}),
				chunk({
					reasoning_details: [
						{ type: "reasoning.text", index: 1, text: "Checking the calendar.", format: "anthropic-claude-v1" },
					],
				}),
				chunk({
					reasoning_details: [
						{ type: "reasoning.text", index: 1, signature: "S1", format: "anthropic-claude-v1" },
					],
				}),
				toolCallChunk(),
				chunk({}, "tool_calls"),
			],
			[chunk({ content: "ok" }), chunk({}, "stop")],
		];

		const assistantMessage = await runOpenAICompletionsStream();
		await runOpenAICompletionsStream([assistantMessage]);

		expect(getAssistantPayload(mockState.payloads[1])?.reasoning_details).toEqual(expectedReasoningDetails);
	});
});

describe("openai-completions reasoning and content in one delta", () => {
	beforeEach(() => {
		mockState.chunkSets = [];
		mockState.payloads = [];
	});

	// https://github.com/earendil-works/pi/issues/10926
	it("places thinking before text when one delta carries reasoning_content and content", async () => {
		mockState.chunkSets = [[chunk({ role: "assistant", reasoning_content: "thinking", content: "answer" }, "stop")]];

		const assistantMessage = await runOpenAICompletionsStream();
		expect(assistantMessage.content).toEqual([
			{ type: "thinking", thinking: "thinking", thinkingSignature: "reasoning_content" },
			{ type: "text", text: "answer" },
		]);
	});

	it("places thinking before text when one delta carries reasoning_details and content", async () => {
		mockState.chunkSets = [[chunk({ reasoning_details: [reasoningDetail], content: "answer" }, "stop")]];

		const assistantMessage = await runOpenAICompletionsStream();
		expect(assistantMessage.content.map((block) => block.type)).toEqual(["thinking", "text"]);
	});
});
