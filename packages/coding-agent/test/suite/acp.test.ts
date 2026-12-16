import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAssistantMessageEventStream, fauxAssistantMessage } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExtensionContext } from "../../src/core/extensions/index.ts";
import acp from "../../src/extensions/acp/index.ts";
import { createHarness, getAssistantTexts, type Harness } from "./harness.ts";

describe("extension-controlled agent execution", () => {
	let harness: Harness;

	afterEach(async () => {
		await harness?.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
		harness?.cleanup();
		if (harnessDir) rmSync(harnessDir, { recursive: true, force: true });
	});

	let harnessDir: string;
	async function connect(mode = "v2") {
		harnessDir = mkdtempSync(join(tmpdir(), "pi-acp-"));
		const fixture = fileURLToPath(new URL("../fixtures/acp-agent.mjs", import.meta.url));
		const command =
			mode === "missing"
				? [join(harnessDir, "missing")]
				: [process.execPath, fixture, join(harnessDir, "cancelled"), mode];
		vi.stubEnv("PI_ACP_AGENTS", JSON.stringify({ test: { command, cwd: harnessDir } }));
		harness = await createHarness({
			extensionFactories: [
				acp,
				(pi) => {
					if (mode === "extra")
						pi.on("before_agent_start", () => ({
							message: { customType: "local", content: "local context", display: false },
						}));
				},
			],
		});
		const { session } = harness;
		await session.setModel(session.modelRuntime.getModel("acp", "test")!);
		return session;
	}

	it("tracks the inserted prompt through idle, projects thinking and text, and reuses the session", async () => {
		const session = await connect();
		await session.prompt("first");
		await session.prompt("second");
		expect(getAssistantTexts(harness)).toEqual(["answer 1: first", "answer 2: second"]);
		expect(harness.eventsOfType("tool_execution_start")).toHaveLength(0);
		const turn = [
			"thinking_start",
			"thinking_delta",
			"thinking_delta",
			"text_start",
			"text_delta",
			"text_delta",
			"thinking_end",
			"text_end",
		];
		expect(harness.eventsOfType("message_update").map((e) => e.assistantMessageEvent.type)).toEqual([
			...turn,
			...turn,
		]);
		expect(session.messages.at(-1)).toMatchObject({
			role: "assistant",
			content: [
				{ type: "thinking", thinking: "fixture summary" },
				{ type: "text", text: "answer 2: second" },
			],
		});
	});

	it("applies late replacements before ending their content blocks", async () => {
		const session = await connect();
		await session.prompt("patch");
		const ends = harness
			.eventsOfType("message_update")
			.flatMap(({ assistantMessageEvent: e }) =>
				e.type === "thinking_end" || e.type === "text_end" ? [e.content] : [],
			);
		expect(ends).toEqual(["corrected", "final"]);
		expect(getAssistantTexts(harness)).toEqual(["final"]);
	});

	it("does not forward synthetic user messages from other extensions", async () => {
		const session = await connect("extra");
		await session.prompt("hello");
		expect(getAssistantTexts(harness)).toEqual(["answer 1: hello"]);
	});

	it("ignores a repeated idle snapshot after insertion and resets on tree navigation", async () => {
		const session = await connect();
		await session.prompt("stale");
		await session.extensionRunner.emit({ type: "session_tree", oldLeafId: null, newLeafId: null });
		await session.prompt("new");
		expect(getAssistantTexts(harness)).toEqual(["answer 1: stale", "answer 1: new"]);
	});

	it("declines permission instead of approving it or treating requires_action as idle", async () => {
		const session = await connect();
		await session.prompt("permission");
		expect(getAssistantTexts(harness)).toEqual(["cancelled"]);
	});

	it.each(["v1", "missing"])("reports setup failure without a fallback provider: %s", async (mode) => {
		const session = await connect(mode);
		await session.prompt("hello");
		expect(session.messages.at(-1)).toMatchObject({ stopReason: "error", provider: "acp" });
		expect(harness.eventsOfType("auto_retry_start")).toHaveLength(0);
	});

	it("cancels remote foreground work after insertion", async () => {
		const session = await connect();
		const run = session.prompt("wait");
		await vi.waitFor(() => expect(harness.eventsOfType("message_update").length).toBeGreaterThan(0));
		await session.abort();
		await run;
		expect(session.messages.at(-1)).toMatchObject({ stopReason: "aborted" });
		expect(readFileSync(join(harnessDir, "cancelled"), "utf8")).toBe("test-session");
	});

	it("reports a disconnect rather than submitting the prompt again", async () => {
		const session = await connect();
		await session.prompt("drop");
		expect(session.messages.at(-1)).toMatchObject({ stopReason: "error" });
		expect(harness.eventsOfType("auto_retry_start")).toHaveLength(0);
	});

	it("runs a virtual selection without a physical provider and leaves the next native request alone", async () => {
		harness = await createHarness({
			extensionFactories: [
				(pi) => {
					pi.registerVirtualModel({
						provider: "other",
						id: "agent",
						name: "Agent",
						route({ model }) {
							return {
								model,
								thinkingLevel: "off",
								stream() {
									const stream = createAssistantMessageEventStream();
									const message = {
										...fauxAssistantMessage("remote"),
										api: model.api,
										provider: model.provider,
										model: model.id,
									};
									stream.push({ type: "done", reason: "stop", message });
									stream.end();
									return stream;
								},
							};
						},
					});
				},
			],
		});
		const { session } = harness;
		harness.setResponses([fauxAssistantMessage("native")]);
		const model = session.modelRuntime.getModel("other", "agent")!;
		await session.setModel(model);
		await expect(
			session.modelRuntime.resolveModel(model, [], { reason: "direct", thinkingLevel: "off" }),
		).rejects.toThrow("direct request");
		const lookup = vi.spyOn(session.agent, "getApiKey");
		await session.prompt("first");
		expect(lookup).not.toHaveBeenCalled();
		expect(getAssistantTexts(harness)).toEqual(["remote"]);
		await session.setModel(harness.getModel());
		await session.prompt("second");
		expect(getAssistantTexts(harness)).toEqual(["remote", "native"]);
		expect(lookup).toHaveBeenCalledWith(harness.getModel().provider);
	});

	it("accepts idle drafts without a run and refuses changes during a turn", async () => {
		let context: ExtensionContext | undefined;
		let during: boolean | undefined;
		const drafts = [{ type: "custom" as const, customType: "checkpoint", data: 123 }];
		harness = await createHarness({
			extensionFactories: [
				(pi) => {
					pi.on("turn_start", (_event, ctx) => {
						context = ctx;
						during = ctx.commitIdleBoundary?.(drafts);
					});
				},
			],
		});
		harness.setResponses([fauxAssistantMessage("done")]);
		await harness.session.prompt("first");
		expect(during).toBe(false);
		expect(context?.commitIdleBoundary?.(drafts)).toBe(true);
		expect(harness.eventsOfType("entry_appended").at(-1)?.entry).toMatchObject(drafts[0]);
		expect(
			harness.sessionManager
				.getBranch()
				.filter((entry) => entry.type === "custom" && entry.customType === "checkpoint"),
		).toHaveLength(1);
		expect(harness.eventsOfType("agent_start")).toHaveLength(1);
	});
});
