import { describe, expect, it } from "vitest";
import { normalizeContext, stream } from "../src/compat.ts";
import type { AssistantMessage, Model, Usage } from "../src/types.ts";

const emptyUsage: Usage = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function buildModel(
	provider: string,
	requiresReasoningContentOnAssistantMessages: boolean,
): Model<"openai-completions"> {
	return {
		id: `${provider}/test-model`,
		name: "Reasoning replay test model",
		api: "openai-completions",
		provider,
		baseUrl: "https://example.invalid/v1",
		reasoning: true,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 128000,
		maxTokens: 4096,
		compat: { requiresReasoningContentOnAssistantMessages },
	};
}

function buildContext(model: Model<"openai-completions">) {
	const assistant: AssistantMessage = {
		role: "assistant",
		content: [
			{
				type: "thinking",
				thinking: "The first answer is 4.",
				thinkingSignature: "reasoning",
			},
			{ type: "text", text: "4" },
		],
		api: model.api,
		provider: model.provider,
		model: model.id,
		usage: emptyUsage,
		stopReason: "stop",
		timestamp: 2,
	};

	return normalizeContext({
		messages: [
			{ role: "user", content: "What is 2+2?", timestamp: 1 },
			assistant,
			{ role: "user", content: "Reply with exactly: pong", timestamp: 3 },
		],
	});
}

async function replayAssistantMessage(model: Model<"openai-completions">): Promise<Record<string, unknown>> {
	let payload: { messages?: Array<Record<string, unknown>> } | undefined;
	await stream(model, buildContext(model), {
		apiKey: "test",
		onPayload: (value) => {
			payload = value as typeof payload;
			// Stop before any network request; the payload is the wire-format witness.
			throw new Error("payload captured");
		},
	}).result();

	const assistant = payload?.messages?.find((message) => message.role === "assistant");
	expect(assistant).toBeDefined();
	return assistant!;
}

function reasoningKeys(message: Record<string, unknown>): string[] {
	return Object.keys(message).filter((key) => key.startsWith("reasoning"));
}

describe("openai-completions legacy reasoning alias replay", () => {
	it("emits only reasoning_content when the backend requires it on assistant messages", async () => {
		const assistant = await replayAssistantMessage(buildModel("cuc-deepseek", true));

		expect(reasoningKeys(assistant)).toEqual(["reasoning_content"]);
		expect(assistant.reasoning_content).toBe("The first answer is 4.");
	});

	it("preserves the stored reasoning field when the compat flag is disabled", async () => {
		const assistant = await replayAssistantMessage(buildModel("other-provider", false));

		expect(reasoningKeys(assistant)).toEqual(["reasoning"]);
		expect(assistant.reasoning).toBe("The first answer is 4.");
	});

	it("keeps the existing opencode-go normalization", async () => {
		const assistant = await replayAssistantMessage(buildModel("opencode-go", false));

		expect(reasoningKeys(assistant)).toEqual(["reasoning_content"]);
		expect(assistant.reasoning_content).toBe("The first answer is 4.");
	});
});
