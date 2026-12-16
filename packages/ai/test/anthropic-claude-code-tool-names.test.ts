import type { BetaTool, MessageCreateParamsStreaming } from "@anthropic-ai/sdk/resources/beta/messages/messages.js";
import { Type } from "typebox";
import { describe, expect, it } from "vitest";
import { type AnthropicOptions, stream } from "../src/api/anthropic-messages.ts";
import { anthropicProvider } from "../src/providers/anthropic.ts";
import type { Model, TranscriptContext } from "../src/types.ts";
import { normalizeContext } from "../src/utils/transcript.ts";

const model: Model<"anthropic-messages"> = {
	id: "claude-haiku-4-5",
	name: "Test Claude",
	api: "anthropic-messages",
	provider: "anthropic",
	baseUrl: "https://anthropic.example",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 200000,
	maxTokens: 100,
};

// A transcript where the model already called `read` once, so the request carries the tool and a past call.
function transcript(): TranscriptContext {
	return normalizeContext({
		tools: [{ name: "read", description: "Read a file", parameters: Type.Object({ path: Type.String() }) }],
		messages: [
			{ role: "user", content: "Read a.txt", timestamp: 1 },
			{
				role: "assistant",
				content: [{ type: "toolCall", id: "toolu_1", name: "read", arguments: { path: "a.txt" } }],
				api: "anthropic-messages",
				provider: "anthropic",
				model: model.id,
				usage: {
					input: 0,
					output: 0,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 0,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
				},
				stopReason: "toolUse",
				timestamp: 2,
			},
			{
				role: "toolResult",
				toolCallId: "toolu_1",
				toolName: "read",
				content: [{ type: "text", text: "hello" }],
				isError: false,
				timestamp: 3,
			},
		],
	});
}

function successResponse(): Response {
	const events = [
		{
			type: "message_start",
			message: { id: "msg_test", model: model.id, usage: { input_tokens: 10, output_tokens: 0 } },
		},
		{ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
		{ type: "message_stop" },
	];
	return new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), {
		headers: { "content-type": "text/event-stream" },
	});
}

// Options with a subscription (OAuth) token and a fetch that records each request body.
function oauthRequest() {
	const payloads: MessageCreateParamsStreaming[] = [];
	const fetch: NonNullable<AnthropicOptions["fetch"]> = async (_input, init) => {
		payloads.push(JSON.parse(init?.body as string) as MessageCreateParamsStreaming);
		return successResponse();
	};
	return { payloads, options: { apiKey: "sk-ant-oat-test", fetch, maxRetries: 0 } satisfies AnthropicOptions };
}

// The tool names a request sent: its tool list and the tool calls in its history.
function sentToolNames(payload: MessageCreateParamsStreaming): { tools: string[]; calls: string[] } {
	return {
		tools: ((payload.tools ?? []) as BetaTool[]).map((tool) => tool.name),
		calls: payload.messages.flatMap((message) =>
			Array.isArray(message.content)
				? message.content.flatMap((block) => (block.type === "tool_use" ? [block.name] : []))
				: [],
		),
	};
}

describe("Claude Code tool names under a Claude subscription", () => {
	it("sends tools under Claude Code's names by default", async () => {
		const { payloads, options } = oauthRequest();
		await anthropicProvider().streamSimple(model, transcript(), options).result();
		expect(sentToolNames(payloads[0])).toEqual({ tools: ["Read"], calls: ["Read"] });
	});

	it("sends tools under their own names from a provider set not to rename them", async () => {
		const { payloads, options } = oauthRequest();
		await anthropicProvider({ claudeCodeToolNames: false }).streamSimple(model, transcript(), options).result();
		expect(sentToolNames(payloads[0])).toEqual({ tools: ["read"], calls: ["read"] });
	});

	it("sends tools under their own names when one request asks for it", async () => {
		const { payloads, options } = oauthRequest();
		await stream(model, transcript(), { ...options, claudeCodeToolNames: false }).result();
		expect(sentToolNames(payloads[0])).toEqual({ tools: ["read"], calls: ["read"] });
	});

	it("keeps the Claude Code identity in the system prompt when tools keep their names", async () => {
		const { payloads, options } = oauthRequest();
		await stream(model, transcript(), { ...options, claudeCodeToolNames: false }).result();
		expect(payloads[0].system).toEqual([
			expect.objectContaining({ text: "You are Claude Code, Anthropic's official CLI for Claude." }),
		]);
	});
});
