import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { ToolResultMessage, TranscriptContext } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { createHarness, getAssistantTexts, getUserTexts, type Harness } from "./harness.ts";

/** A tool that blocks until aborted (rejects on the run's abort signal) or released. */
function createBlockingTool(): { tool: AgentTool; release: () => void } {
	let releaseTool: () => void = () => {};
	const released = new Promise<void>((resolve) => {
		releaseTool = resolve;
	});
	const tool: AgentTool = {
		name: "wait",
		label: "Wait",
		description: "Wait until aborted or released",
		parameters: { type: "object", properties: {} } as AgentTool["parameters"],
		execute: async (_toolCallId, _params, signal) => {
			await new Promise<void>((resolve, reject) => {
				const onAbort = () => reject(new Error("aborted"));
				signal?.addEventListener("abort", onAbort, { once: true });
				released.then(() => {
					signal?.removeEventListener("abort", onAbort);
					resolve();
				});
			});
			return { content: [{ type: "text", text: "released" }], details: {} };
		},
	};
	return { tool, release: releaseTool };
}

/** Role sequence of the LLM-visible messages captured by a faux response factory. */
function roleSequence(context: TranscriptContext): string[] {
	return context.messages.map((message) => message.role);
}

function waitForToolStart(harness: Harness, toolName = "wait"): Promise<void> {
	return new Promise<void>((resolve) => {
		const unsubscribe = harness.session.subscribe((event) => {
			if (event.type === "tool_execution_start" && event.toolName === toolName) {
				unsubscribe();
				resolve();
			}
		});
	});
}

describe("AgentSession.interrupt", () => {
	const harnesses: Harness[] = [];

	it("stops the active run and starts a new run with the message", async () => {
		const { tool } = createBlockingTool();
		const harness = await createHarness({ tools: [tool] });
		harnesses.push(harness);

		const seenAfterInterrupt: TranscriptContext[] = [];
		harness.setResponses([
			fauxAssistantMessage(fauxToolCall("wait", {}), { stopReason: "toolUse" }),
			// Consumed by the aborted run's final in-flight call; its partial is dropped on replay.
			fauxAssistantMessage("discarded"),
			(context) => {
				seenAfterInterrupt.push(context);
				return fauxAssistantMessage("interrupted response");
			},
		]);

		const promptPromise = harness.session.prompt("start");
		await waitForToolStart(harness);
		// The wait tool rejects on abort, so the first run settles once interrupted.
		await harness.session.interrupt("stop that");
		await promptPromise;

		expect(getUserTexts(harness)).toEqual(["start", "stop that"]);
		const assistants = getAssistantTexts(harness);
		expect(assistants[assistants.length - 1]).toBe("interrupted response");

		// The post-interrupt request ends with the interrupt message and never orphans the
		// aborted turn's tool-call pair.
		expect(seenAfterInterrupt).toHaveLength(1);
		const payloadRoles = roleSequence(seenAfterInterrupt[0]);
		expect(payloadRoles[0]).toBe("system");
		expect(payloadRoles[payloadRoles.length - 1]).toBe("user");
		expect(payloadRoles).toContain("toolResult");
		const payloadUsers = seenAfterInterrupt[0].messages.filter((m) => m.role === "user");
		expect(payloadUsers).toHaveLength(2);
		// The aborted wait tool is recorded as an error result.
		const waitResult = harness.session.messages.findLast(
			(message): message is ToolResultMessage => message.role === "toolResult" && message.toolName === "wait",
		);
		expect(waitResult?.isError).toBe(true);
	});

	it("delivers a prompt with streamingBehavior interrupt like interrupt()", async () => {
		const { tool } = createBlockingTool();
		const harness = await createHarness({ tools: [tool] });
		harnesses.push(harness);

		harness.setResponses([
			fauxAssistantMessage(fauxToolCall("wait", {}), { stopReason: "toolUse" }),
			fauxAssistantMessage("discarded"),
			fauxAssistantMessage("interrupted response"),
		]);
		const promptPromise = harness.session.prompt("start");
		await waitForToolStart(harness);
		const dispositions: string[] = [];
		const interruptPromise = harness.session.prompt("stop that", {
			streamingBehavior: "interrupt",
			preflightResult: (disposition) => dispositions.push(disposition),
		});
		await interruptPromise;
		await promptPromise;

		expect(dispositions).toEqual(["started"]);
		expect(getUserTexts(harness)).toEqual(["start", "stop that"]);
		const assistants = getAssistantTexts(harness);
		expect(assistants[assistants.length - 1]).toBe("interrupted response");
	});

	it("delivers steering messages queued before the interrupt first, in FIFO order", async () => {
		const { tool } = createBlockingTool();
		const harness = await createHarness({ tools: [tool] });
		harnesses.push(harness);

		harness.setResponses([
			fauxAssistantMessage(fauxToolCall("wait", {}), { stopReason: "toolUse" }),
			fauxAssistantMessage("discarded"),
			fauxAssistantMessage("handled both"),
		]);

		const promptPromise = harness.session.prompt("start");
		await waitForToolStart(harness);
		await harness.session.steer("steer one");
		await harness.session.interrupt("interrupt two");
		await promptPromise;

		expect(getUserTexts(harness)).toEqual(["start", "steer one", "interrupt two"]);
		const assistants = getAssistantTexts(harness);
		expect(assistants[assistants.length - 1]).toBe("handled both");
		expect(harness.getPendingResponseCount()).toBe(0);
	});

	it("behaves like prompt when the agent is idle", async () => {
		const harness = await createHarness();
		harnesses.push(harness);

		harness.setResponses([fauxAssistantMessage("idle response")]);

		await harness.session.interrupt("just send it");

		expect(getUserTexts(harness)).toEqual(["just send it"]);
		expect(getAssistantTexts(harness)).toEqual(["idle response"]);
	});
});
