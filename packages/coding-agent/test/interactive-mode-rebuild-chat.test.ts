import { Container, getCapabilities, type SettingsList, setCapabilities } from "@earendil-works/pi-tui";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { AgentSessionEvent } from "../src/core/agent-session.ts";
import { SessionManager } from "../src/core/session-manager.ts";
import { SettingsManager } from "../src/core/settings-manager.ts";
import { InteractiveMode } from "../src/modes/interactive/interactive-mode.ts";
import { initTheme } from "../src/modes/interactive/theme/theme.ts";
import { stripAnsi } from "../src/utils/ansi.ts";
import { assistantMsg } from "./utilities.ts";

function setup() {
	const chat = new Container();
	const session = {
		sessionManager: SessionManager.inMemory(),
		settingsManager: SettingsManager.inMemory(),
		isStreaming: false,
		modelRuntime: { getAvailableSnapshot: () => [] },
		extensionRunner: { emitUserBash: async () => undefined },
		executeBash: vi.fn(),
	};
	let list!: SettingsList;
	const mode = Object.create(InteractiveMode.prototype) as {
		showSettingsSelector(): void;
		handleEvent(event: AgentSessionEvent): Promise<void>;
		handleBashCommand(command: string): Promise<void>;
		renderInitialMessages(): void;
		rebuildChatFromMessages(): void;
		showStatus(message: string): void;
	};
	Object.assign(mode, {
		runtimeHost: { session },
		chatContainer: chat,
		isInitialized: true,
		getRegisteredToolDefinition: () => undefined,
		getMarkdownTransformers: () => [],
		updateEditorBorderColor: vi.fn(),
		renderProjectTrustWarningIfNeeded: vi.fn(),
		pendingTools: new Map(),
		pendingBashComponents: [],
		outputPad: 1,
		ui: { requestRender: vi.fn(), terminal: { rows: 24 } },
		footer: { invalidate: vi.fn() },
		programStatus: { handleEvent: vi.fn() },
		themeController: { getThemeSelection: () => "dark", getTerminalTheme: () => "dark" },
		showSelector(factory: (done: () => void) => { focus: SettingsList }) {
			list = factory(vi.fn()).focus;
		},
	});
	function openSettings() {
		mode.showSettingsSelector();
		return list;
	}
	function toggleCacheWarmingNotice() {
		const list = openSettings();
		list.selectItem("notices");
		list.handleInput("\r");
		list.handleInput("\x1b[B");
		list.handleInput("\r");
	}
	return {
		mode,
		session,
		chat,
		openSettings,
		toggleCacheWarmingNotice,
		render: () => stripAnsi(chat.render(120).join("\n")),
	};
}

// #13122
describe("changing /settings with live chat output", () => {
	const capabilities = getCapabilities();
	beforeEach(() => {
		initTheme("dark");
		setCapabilities({ images: null, trueColor: false, hyperlinks: true });
	});
	afterEach(() => setCapabilities(capabilities));

	test("updates link URLs in the streaming reply and keeps the final text", async () => {
		const { mode, session, openSettings, render } = setup();
		session.isStreaming = true;
		await mode.handleEvent({ type: "message_start", message: assistantMsg("See [Pi](https://pi.dev/)") });
		expect(render()).not.toContain("(https://pi.dev/)");
		const list = openSettings();
		list.selectItem("show-link-urls");
		list.handleInput("\r");
		expect(render()).toContain("Pi (https://pi.dev/)");
		await mode.handleEvent({ type: "message_end", message: assistantMsg("See [Pi](https://pi.dev/) here") });
		expect(render()).toContain("Pi (https://pi.dev/) here");
	});

	test("keeps tool output and refreshes historical notices once the agent settles", async () => {
		const { mode, session, chat, toggleCacheWarmingNotice, render } = setup();
		session.sessionManager.appendUsage("cache_warm", "anthropic", "test", assistantMsg("").usage);
		session.isStreaming = true;
		const tool = { toolCallId: "call", toolName: "bash", args: { command: "echo first" } };
		await mode.handleEvent({ type: "tool_execution_start", ...tool });
		await mode.handleEvent({
			type: "tool_execution_update",
			...tool,
			partialResult: { content: [{ type: "text", text: "partial output" }], details: {} },
		});
		const clear = vi.spyOn(chat, "clear");
		// Changes during one run should produce a single refresh with the last value.
		for (let i = 0; i < 3; i++) toggleCacheWarmingNotice();
		expect(session.settingsManager.getNotices().cacheWarming).toBe(true);
		expect(render()).toContain("partial output");
		expect(clear).not.toHaveBeenCalled();
		session.isStreaming = false;
		await mode.handleEvent({ type: "agent_settled", aborted: false });
		expect(clear).toHaveBeenCalledTimes(1);
		expect(render()).toContain("Cache warmed");
		toggleCacheWarmingNotice();
		expect(render()).not.toContain("Cache warmed");
	});

	test("keeps standalone bash output until completion and shows errors after refreshing notices", async () => {
		const { mode, session, toggleCacheWarmingNotice, render } = setup();
		session.sessionManager.appendUsage("cache_warm", "anthropic", "test", assistantMsg("").usage);
		let duringCommand = "";
		session.executeBash.mockImplementation(async (_command: string, onChunk: (chunk: string) => void) => {
			onChunk("partial output");
			toggleCacheWarmingNotice();
			duringCommand = render();
			throw new Error("execution failed");
		});
		await mode.handleBashCommand("echo first");
		expect(duringCommand).toContain("partial output");
		expect(render()).toContain("Cache warmed");
		expect(render()).toContain("Bash command failed: execution failed");
	});

	test.each(["renderInitialMessages", "rebuildChatFromMessages"] as const)(
		"keeps status messages added after %s while a bash command finishes",
		async (refresh) => {
			const { mode, session, chat, toggleCacheWarmingNotice, render } = setup();
			session.executeBash.mockImplementation(async () => {
				toggleCacheWarmingNotice();
				// Navigation or reload has already rendered the new notice settings.
				chat.clear();
				mode[refresh]();
				mode.showStatus("Transcript refreshed");
				return { output: "", exitCode: 0, cancelled: false, truncated: false };
			});
			await mode.handleBashCommand("echo first");
			expect(render()).toContain("Transcript refreshed");
		},
	);
});
