import type { AssistantMessage, ToolResultMessage } from "@earendil-works/pi-ai";
import { Container, getCapabilities, setCapabilities, type TUI } from "@earendil-works/pi-tui";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { AgentSessionEvent } from "../src/core/agent-session.ts";
import { SessionManager } from "../src/core/session-manager.ts";
import { SettingsManager } from "../src/core/settings-manager.ts";
import { AssistantMessageComponent } from "../src/modes/interactive/components/assistant-message.ts";
import { BashExecutionComponent } from "../src/modes/interactive/components/bash-execution.ts";
import { ToolExecutionComponent } from "../src/modes/interactive/components/tool-execution.ts";
import { InteractiveMode } from "../src/modes/interactive/interactive-mode.ts";
import { initTheme } from "../src/modes/interactive/theme/theme.ts";
import { stripAnsi } from "../src/utils/ansi.ts";
import { userMsg } from "./utilities.ts";

function makeAssistantMessage(
	content: AssistantMessage["content"],
	stopReason: AssistantMessage["stopReason"] = "stop",
): AssistantMessage {
	return {
		role: "assistant",
		content,
		api: "anthropic-messages",
		provider: "anthropic",
		model: "claude-sonnet-4-6",
		usage: {
			input: 10,
			output: 20,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 30,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason,
		timestamp: 1,
	};
}

interface RebuildHarness {
	mode: InteractiveMode;
	ui: TUI;
	sessionManager: SessionManager;
	settingsManager: SettingsManager;
	chatContainer: Container;
	pendingTools: Map<string, ToolExecutionComponent>;
	getUnpersistedCompletedTools: () => Map<string, ToolExecutionComponent> | undefined;
	handleEvent: (event: AgentSessionEvent) => Promise<void>;
	rebuildChatFromMessages: () => void;
	renderChat: () => string;
}

function createHarness(): RebuildHarness {
	const sessionManager = SessionManager.inMemory("/tmp");
	sessionManager.appendMessage(userMsg("hello"));
	const settingsManager = SettingsManager.inMemory();
	const chatContainer = new Container();
	const pendingTools = new Map<string, ToolExecutionComponent>();
	const ui = {
		terminal: { rows: 24, setProgress: vi.fn() },
		requestRender: vi.fn(),
	} as unknown as TUI;

	const mode = Object.create(InteractiveMode.prototype) as InteractiveMode;
	Object.assign(mode, {
		runtimeHost: {
			session: {
				sessionManager,
				settingsManager,
				retryAttempt: 0,
				modelRuntime: undefined,
				extensionRunner: {
					getMarkdownTransformers: () => [],
					resolveToolRenderers: (_name: string, fallback: () => unknown) => fallback(),
				},
				getToolDefinition: () => undefined,
			},
		},
		chatContainer,
		pendingMessagesContainer: new Container(),
		isInitialized: true,
		pendingTools,
		entriesRenderedByBoundaryCompaction: new Set<string>(),
		streamingComponent: undefined,
		streamingMessage: undefined,
		bashComponent: undefined,
		pendingBashComponents: [],
		toolOutputExpanded: true,
		hideThinkingBlock: false,
		hiddenThinkingLabel: "Thinking...",
		outputPad: 1,
		footer: { invalidate: vi.fn() },
		programStatus: { handleEvent: vi.fn() },
		ui,
		renderer: undefined,
		getMarkdownTransformers: () => [],
		maybeShowThinkingDropNotice: vi.fn(),
		maybeShowCacheMissNotice: vi.fn(),
		maybeSuggestBugReport: vi.fn(),
		maybeShowInstallChangeWarning: vi.fn(),
	});

	const handleEventMethod = Reflect.get(InteractiveMode.prototype, "handleEvent") as (
		this: InteractiveMode,
		event: AgentSessionEvent,
	) => Promise<void>;
	const rebuildMethod = Reflect.get(InteractiveMode.prototype, "rebuildChatFromMessages") as (
		this: InteractiveMode,
	) => void;

	return {
		mode,
		ui,
		sessionManager,
		settingsManager,
		chatContainer,
		pendingTools,
		getUnpersistedCompletedTools: () =>
			Reflect.get(mode, "unpersistedCompletedTools") as Map<string, ToolExecutionComponent> | undefined,
		handleEvent: (event) => handleEventMethod.call(mode, event),
		rebuildChatFromMessages: () => rebuildMethod.call(mode),
		renderChat: () => stripAnsi(chatContainer.render(120).join("\n")),
	};
}

describe("InteractiveMode.rebuildChatFromMessages during active turns", () => {
	const previousCapabilities = getCapabilities();

	beforeEach(() => {
		initTheme("dark");
		setCapabilities({ images: null, trueColor: false, hyperlinks: true });
	});

	afterEach(() => {
		setCapabilities(previousCapabilities);
	});

	test("keeps the streaming assistant reply mounted and applies updated Show link URLs setting", async () => {
		const h = createHarness();
		const initial = makeAssistantMessage([{ type: "text", text: "See [Pi](https://pi.dev/)" }]);
		const updated = makeAssistantMessage([{ type: "text", text: "See [Pi](https://pi.dev/) and more" }]);

		await h.handleEvent({ type: "message_start", message: initial });
		expect(h.renderChat()).not.toContain("(https://pi.dev/)");

		h.settingsManager.setShowLinkUrls(true);
		h.rebuildChatFromMessages();

		expect(h.renderChat()).toContain("Pi (https://pi.dev/)");

		await h.handleEvent({
			type: "message_update",
			message: updated,
			assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: " and more", partial: updated },
		});
		expect(h.renderChat()).toContain("Pi (https://pi.dev/) and more");

		await h.handleEvent({ type: "message_end", message: updated });
		expect(h.renderChat()).toContain("Pi (https://pi.dev/) and more");
		expect(h.chatContainer.children.some((child) => child instanceof AssistantMessageComponent)).toBe(true);
	});

	test("keeps streamed tool calls mounted after the streaming reply without duplicating on later updates", async () => {
		const h = createHarness();
		const started = makeAssistantMessage([]);
		const withTool = makeAssistantMessage([
			{ type: "text", text: "Running check" },
			{ type: "toolCall", id: "tc-stream", name: "bash", arguments: { command: "echo hi" } },
		]);
		const updatedTool = makeAssistantMessage([
			{ type: "text", text: "Running check" },
			{ type: "toolCall", id: "tc-stream", name: "bash", arguments: { command: "echo hi && pwd" } },
		]);

		await h.handleEvent({ type: "message_start", message: started });
		await h.handleEvent({
			type: "message_update",
			message: withTool,
			assistantMessageEvent: { type: "toolcall_start", contentIndex: 1, partial: withTool },
		});

		const originalTool = h.pendingTools.get("tc-stream");
		expect(originalTool).toBeDefined();

		h.rebuildChatFromMessages();

		expect(h.pendingTools.get("tc-stream")).toBe(originalTool);
		const assistantIndex = h.chatContainer.children.findIndex((c) => c instanceof AssistantMessageComponent);
		const toolIndex = h.chatContainer.children.indexOf(originalTool!);
		expect(assistantIndex).toBeGreaterThanOrEqual(0);
		expect(toolIndex).toBeGreaterThan(assistantIndex);

		await h.handleEvent({
			type: "message_update",
			message: updatedTool,
			assistantMessageEvent: { type: "toolcall_delta", contentIndex: 1, delta: "", partial: updatedTool },
		});

		const toolComponents = h.chatContainer.children.filter((c) => c instanceof ToolExecutionComponent);
		expect(toolComponents).toHaveLength(1);
		expect(toolComponents[0]).toBe(originalTool);
	});

	test("preserves live running tool output when rebuilding during tool execution", async () => {
		const h = createHarness();
		const assistant = makeAssistantMessage(
			[{ type: "toolCall", id: "tc-bash", name: "bash", arguments: { command: "echo step" } }],
			"toolUse",
		);

		await h.handleEvent({ type: "message_start", message: assistant });
		await h.handleEvent({
			type: "message_update",
			message: assistant,
			assistantMessageEvent: { type: "toolcall_start", contentIndex: 0, partial: assistant },
		});
		await h.handleEvent({ type: "message_end", message: assistant });
		h.sessionManager.appendMessage(assistant);

		await h.handleEvent({
			type: "tool_execution_start",
			toolCallId: "tc-bash",
			toolName: "bash",
			args: { command: "echo step" },
		});
		await h.handleEvent({
			type: "tool_execution_update",
			toolCallId: "tc-bash",
			toolName: "bash",
			args: { command: "echo step" },
			partialResult: { content: [{ type: "text", text: "partial-line-1\npartial-line-2" }], details: {} },
		});

		const runningComponent = h.pendingTools.get("tc-bash");
		expect(runningComponent).toBeDefined();
		expect(h.renderChat()).toContain("partial-line-1");

		h.settingsManager.setNotice("cacheMisses", false);
		h.rebuildChatFromMessages();

		expect(h.pendingTools.get("tc-bash")).toBe(runningComponent);
		expect(h.chatContainer.children).toContain(runningComponent);
		expect(h.renderChat()).toContain("partial-line-1");
		expect(h.renderChat()).toContain("partial-line-2");

		await h.handleEvent({
			type: "tool_execution_end",
			toolCallId: "tc-bash",
			toolName: "bash",
			result: { content: [{ type: "text", text: "final-output" }], details: {} },
			isError: false,
		});
		expect(h.renderChat()).toContain("final-output");
	});

	test("preserves finished sibling tool output in a parallel batch before toolResult persistence", async () => {
		const h = createHarness();
		const assistant = makeAssistantMessage(
			[
				{ type: "toolCall", id: "tc-fast", name: "bash", arguments: { command: "echo fast" } },
				{ type: "toolCall", id: "tc-slow", name: "bash", arguments: { command: "sleep 5" } },
			],
			"toolUse",
		);

		await h.handleEvent({ type: "message_start", message: assistant });
		await h.handleEvent({
			type: "message_update",
			message: assistant,
			assistantMessageEvent: { type: "toolcall_start", contentIndex: 0, partial: assistant },
		});
		await h.handleEvent({ type: "message_end", message: assistant });
		h.sessionManager.appendMessage(assistant);

		await h.handleEvent({
			type: "tool_execution_start",
			toolCallId: "tc-fast",
			toolName: "bash",
			args: { command: "echo fast" },
		});
		await h.handleEvent({
			type: "tool_execution_start",
			toolCallId: "tc-slow",
			toolName: "bash",
			args: { command: "sleep 5" },
		});
		await h.handleEvent({
			type: "tool_execution_end",
			toolCallId: "tc-fast",
			toolName: "bash",
			result: { content: [{ type: "text", text: "fast-result-done" }], details: {} },
			isError: false,
		});
		await h.handleEvent({
			type: "tool_execution_update",
			toolCallId: "tc-slow",
			toolName: "bash",
			args: { command: "sleep 5" },
			partialResult: { content: [{ type: "text", text: "slow-still-running" }], details: {} },
		});

		const slowComponent = h.pendingTools.get("tc-slow");
		h.rebuildChatFromMessages();

		expect(h.pendingTools.has("tc-fast")).toBe(false);
		expect(h.pendingTools.get("tc-slow")).toBe(slowComponent);
		expect(h.renderChat()).toContain("fast-result-done");
		expect(h.renderChat()).toContain("slow-still-running");

		const fastResultMessage: ToolResultMessage = {
			role: "toolResult",
			toolCallId: "tc-fast",
			toolName: "bash",
			content: [{ type: "text", text: "fast-result-done" }],
			isError: false,
			timestamp: 2,
		};
		await h.handleEvent({ type: "message_end", message: fastResultMessage });
		expect(h.getUnpersistedCompletedTools()?.has("tc-fast")).toBe(false);
	});

	test("keeps an idle !bash component mounted in chatContainer without moving a deferred one", () => {
		const h = createHarness();
		const idleBash = new BashExecutionComponent("echo live", h.ui, false, 1);
		idleBash.appendOutput("live-bash-chunk");
		h.chatContainer.addChild(idleBash);
		Object.assign(h.mode, { bashComponent: idleBash });

		h.rebuildChatFromMessages();

		expect(h.chatContainer.children).toContain(idleBash);
		expect(h.renderChat()).toContain("live-bash-chunk");

		const deferredBash = new BashExecutionComponent("echo deferred", h.ui, false, 1);
		deferredBash.appendOutput("deferred-chunk");
		Object.assign(h.mode, { bashComponent: deferredBash });

		h.rebuildChatFromMessages();

		expect(h.chatContainer.children).not.toContain(deferredBash);
	});
});
