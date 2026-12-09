import { fauxAssistantMessage, fauxToolCall, type ImageContent } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "../harness.ts";

const COPILOT_413 = 'github-copilot API error (413): {"message":"failed to parse request","code":""}';
// OpenCode Go sends its 48 MiB body cap as HTTP 400 with a message that also looks like a transient upstream failure.
const OPENCODE_GO_400 =
	'400: {"param":null,"type":"invalid_request_error","code":"invalid_request_error","message":"Upstream request failed: [invalid_request_error] decoded body exceeds 50331648 bytes (request_id: gw-ede9672ddf8c-33635dd)"}';
const OPENCODE_GO_LIMIT = 50_331_648;
const RECENT_PROMPT = "Continue the task using the recent notes.";

function seedImageHistory(harness: Harness, imageData: string): void {
	const timestamp = Date.now() - 10_000;
	const model = harness.getModel();
	harness.sessionManager.appendMessage({ role: "user", content: "Review the old images", timestamp });
	harness.sessionManager.appendMessage({
		...fauxAssistantMessage(fauxToolCall("read", { path: "old-images" }, { id: "read-images" }), {
			stopReason: "toolUse",
			timestamp,
		}),
		provider: model.provider,
		api: model.api,
		model: model.id,
	});
	harness.sessionManager.appendMessage({
		role: "toolResult",
		toolCallId: "read-images",
		toolName: "read",
		content: Array.from(
			{ length: 140 },
			(): ImageContent => ({
				type: "image",
				mimeType: "image/png",
				data: imageData,
			}),
		),
		isError: false,
		timestamp,
	});
	harness.sessionManager.appendMessage({
		...fauxAssistantMessage("Finished reviewing the old images", { timestamp }),
		provider: model.provider,
		api: model.api,
		model: model.id,
	});
	// Keep a completed recent turn so recovery does not summarize the entire current
	// request when it omits the failed assistant attempt. The old images are outside
	// the default 20k-token retained tail.
	harness.sessionManager.appendMessage({
		role: "user",
		content: `Recent task notes: ${"x".repeat(80_000)}`,
		timestamp,
	});
	harness.sessionManager.appendMessage({
		...fauxAssistantMessage("Ready to continue", { timestamp }),
		provider: model.provider,
		api: model.api,
		model: model.id,
	});
	harness.session.agent.state.messages = harness.sessionManager.buildSessionContext().messages;
}

describe("Request-size overflow recovery", () => {
	const harnesses: Harness[] = [];

	afterEach(() => {
		while (harnesses.length > 0) harnesses.pop()?.cleanup();
	});

	it.each([
		{ provider: "github-copilot", errorMessage: COPILOT_413 }, // #4642
		{ provider: "opencode-go", errorMessage: OPENCODE_GO_400 }, // #12625
	])(
		"compacts an image-heavy history and retries after the real $provider error",
		async ({ provider, errorMessage }) => {
			const harness = await createHarness({
				provider,
				models: [{ id: `faux-${provider}`, contextWindow: 1_000_000 }],
			});
			harnesses.push(harness);
			// Synthetic base64 only; no image decoding or network calls are involved.
			seedImageHistory(harness, "A".repeat(384 * 1024));
			harness.setResponses([
				(context) => {
					// Larger than OpenCode Go's 48 MiB cap, the higher of the two providers' byte limits.
					expect(Buffer.byteLength(JSON.stringify(context))).toBeGreaterThan(OPENCODE_GO_LIMIT);
					// Throwing produces the zero-usage error seen in the affected session.
					throw new Error(errorMessage);
				},
				// The overflow recovery summarization runs on the compacted, image-free context.
				() => fauxAssistantMessage("The old images have been reviewed. Continue with the recent task."),
				(context) => {
					// The retried request no longer carries the images, so it stays under the byte limit.
					expect(JSON.stringify(context)).not.toContain('"type":"image"');
					return fauxAssistantMessage("Continued after compaction");
				},
			]);

			await harness.session.prompt(RECENT_PROMPT);

			expect(harness.faux.state.callCount).toBe(3);
			expect(harness.eventsOfType("compaction_start")).toEqual([{ type: "compaction_start", reason: "overflow" }]);
			expect(harness.eventsOfType("compaction_end").at(-1)).toMatchObject({
				reason: "overflow",
				aborted: false,
				willRetry: true,
			});
			// The session continued to a final answer instead of resending the oversized request.
			expect(harness.session.getLastAssistantText()).toBe("Continued after compaction");
		},
	);
});
