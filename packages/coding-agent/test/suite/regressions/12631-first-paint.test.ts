import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { type EditorComponent, Text, type TUI } from "@earendil-works/pi-tui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VirtualTerminal } from "../../../../tui/test/virtual-terminal.ts";
import { AgentSessionRuntime } from "../../../src/core/agent-session-runtime.ts";
import type { AgentSessionServices } from "../../../src/core/agent-session-services.ts";
import type { ExtensionFactory } from "../../../src/core/extensions/index.ts";
import { CustomEditor } from "../../../src/modes/interactive/components/custom-editor.ts";
import { InteractiveMode } from "../../../src/modes/interactive/interactive-mode.ts";
import lightTheme from "../../../src/modes/interactive/theme/light.json" with { type: "json" };
import {
	theme as currentTheme,
	getEditorTheme,
	getThemeByName,
	initTheme,
	loadThemeFromPath,
} from "../../../src/modes/interactive/theme/theme.ts";
import type { InteractiveThemeController } from "../../../src/modes/interactive/theme/theme-controller.ts";
import * as syntaxHighlight from "../../../src/utils/syntax-highlight.ts";
import * as toolsManager from "../../../src/utils/tools-manager.ts";
import { createTestExtensionsResult } from "../../utilities.ts";
import { createHarness, type Harness } from "../harness.ts";

type ModeState = {
	editor: EditorComponent;
	ui: TUI;
	themeController: InteractiveThemeController;
	registerSignalHandlers(): void;
	ensurePngTranscoder(): void;
	getChangelogForDisplay(): undefined;
	handleReloadCommand(): Promise<void>;
	showExtensionError(path: string, message: string): void;
};

class NamedEditor extends CustomEditor {
	label = "REGISTERED_EDITOR";

	override render(): string[] {
		return [this.label];
	}
}

const cleanups: Array<() => Promise<void>> = [];

async function createMode(factories: ExtensionFactory[], getThemeSetting = () => "dark") {
	const harnesses: Harness[] = [];
	const build = async () => {
		const harness = await createHarness({
			extensionFactories: factories,
			settings: { quietStartup: true, theme: getThemeSetting(), cacheWarming: "off" },
		});
		harnesses.push(harness);
		const services: AgentSessionServices = {
			cwd: harness.tempDir,
			agentDir: harness.tempDir,
			modelRuntime: harness.session.modelRuntime,
			settingsManager: harness.settingsManager,
			resourceLoader: harness.session.resourceLoader,
			diagnostics: [],
		};
		return {
			session: harness.session,
			services,
			diagnostics: [],
			extensionsResult: harness.session.resourceLoader.getExtensions(),
		};
	};
	const initial = await build();
	const runtime = new AgentSessionRuntime(initial.session, initial.services, build);
	const terminal = new VirtualTerminal(80, 24);
	const mode = new InteractiveMode(runtime, { terminal, tuiMode: "regular" });
	// The private state is inspected only at the host boundary; initialization and binding run unchanged.
	const state = mode as unknown as ModeState;
	vi.spyOn(state, "registerSignalHandlers").mockImplementation(() => {});
	vi.spyOn(state, "ensurePngTranscoder").mockImplementation(() => {});
	vi.spyOn(state, "getChangelogForDisplay").mockReturnValue(undefined);
	const frames: string[] = [];
	vi.spyOn(state.themeController, "waitForTerminalColors").mockImplementation(async () => {
		state.ui.renderNow();
		frames.push((await terminal.flushAndGetViewport()).join("\n"));
	});
	cleanups.push(async () => {
		mode.stop();
		await runtime.dispose();
		for (const harness of harnesses) harness.cleanup();
	});
	return { mode, state, terminal, runtime, frames, harness: harnesses[0] };
}

// #12631: load-time editor/footer declarations must be installed before the first UI frame.
describe("extension editor and footer before first paint", () => {
	beforeEach(() => {
		initTheme("dark");
		vi.spyOn(toolsManager, "ensureTool").mockResolvedValue("/unused/tool");
		vi.spyOn(syntaxHighlight, "loadAllHighlightLanguages").mockResolvedValue();
	});

	afterEach(async () => {
		for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
		vi.restoreAllMocks();
	});

	it("paints registered components before session_start and keeps the editor responsive", async () => {
		const started = vi.fn();
		const { mode, state, terminal, frames } = await createMode([
			(pi) => {
				pi.registerEditor((tui, theme, keybindings) => new NamedEditor(tui, theme, keybindings));
				pi.registerFooter(() => new Text("REGISTERED_FOOTER", 0, 0));
				pi.on("session_start", () => started());
			},
		]);
		await mode.init();
		expect(frames[0]).toContain("REGISTERED_EDITOR");
		expect(frames[0]).toContain("REGISTERED_FOOTER");
		expect(started).toHaveBeenCalledOnce();
		terminal.sendInput("hello");
		expect(state.editor.getText()).toBe("hello");
		terminal.sendInput("\r");
		await expect(mode.getUserInput()).resolves.toBe("hello");
		const changed = vi.spyOn(mode, "clearEditor");
		terminal.sendInput("\x03");
		expect(changed).toHaveBeenCalledOnce();
	});

	it("preserves text submitted while startup is still running", async () => {
		const { mode, state, terminal } = await createMode([
			(pi) => pi.registerEditor((tui, theme, keys) => new NamedEditor(tui, theme, keys)),
		]);
		vi.spyOn(state.themeController, "waitForTerminalColors").mockImplementation(async () => {
			terminal.sendInput("early input");
			terminal.sendInput("\r");
			expect(state.editor.getText()).toBe("early input");
		});
		await mode.init();
		expect(state.editor.getText()).toBe("early input");
		terminal.sendInput("\r");
		await expect(mode.getUserInput()).resolves.toBe("early input");
	});

	it("keeps runtime-only replacement behavior available", async () => {
		const { mode, frames, terminal } = await createMode([
			(pi) => {
				pi.on("session_start", (_event, ctx) => {
					ctx.ui.setEditorComponent((tui, theme, keys) => new NamedEditor(tui, theme, keys));
					ctx.ui.setFooter(() => new Text("RUNTIME_FOOTER", 0, 0));
				});
			},
		]);
		await mode.init();
		expect(frames[0]).not.toContain("REGISTERED_EDITOR");
		expect(frames[0]).not.toContain("RUNTIME_FOOTER");
		const finalFrame = (await terminal.flushAndGetViewport()).join("\n");
		expect(finalFrame).toContain("REGISTERED_EDITOR");
		expect(finalFrame).toContain("RUNTIME_FOOTER");
	});

	it("uses the first extension's last declaration", async () => {
		const unused = vi.fn(() => new Text("UNUSED"));
		const { mode, frames } = await createMode([
			(pi) => {
				pi.registerFooter(unused);
				pi.registerFooter(() => new Text("FIRST_FOOTER", 0, 0));
				pi.registerEditor((tui, theme, keys) => new NamedEditor(tui, theme, keys));
			},
			(pi) => {
				pi.registerFooter(unused);
				pi.registerEditor(() => {
					throw new Error("second editor must not run");
				});
			},
		]);
		await mode.init();
		expect(frames[0]).toContain("FIRST_FOOTER");
		expect(frames[0]).toContain("REGISTERED_EDITOR");
		expect(unused).not.toHaveBeenCalled();
	});

	it("reports a throwing factory and restores defaults", async () => {
		const { mode, state, terminal } = await createMode([
			(pi) => {
				pi.registerEditor(() => {
					throw new Error("editor failed");
				});
				pi.registerFooter(() => {
					throw new Error("footer failed");
				});
			},
		]);
		await mode.init();
		state.ui.renderNow();
		const output = terminal.getViewport().join("\n");
		expect(output).toContain("editor failed");
		expect(output).toContain("footer failed");
		expect(output).not.toContain("REGISTERED_EDITOR");
		expect(state.editor).toBeInstanceOf(CustomEditor);
	});

	it("allows a session_start dialog and runtime component overrides", async () => {
		let answered = false;
		const { mode, terminal } = await createMode([
			(pi) => {
				pi.registerFooter(() => new Text("REGISTERED_FOOTER", 0, 0));
				pi.on("session_start", async (_event, ctx) => {
					const answer = ctx.ui.confirm("Continue?", "Startup dialog");
					terminal.sendInput("\r");
					answered = await answer;
					ctx.ui.setFooter(() => new Text("RUNTIME_FOOTER", 0, 0));
				});
			},
		]);
		await mode.init();
		expect(answered).toBe(true);
		expect((await terminal.flushAndGetViewport()).join("\n")).toContain("RUNTIME_FOOTER");
	});

	it("reinstalls components for a replacement session and disposes the old footer once", async () => {
		const disposed = vi.fn();
		const { mode, runtime, terminal } = await createMode([
			(pi) => {
				pi.registerEditor((tui, theme, keys) => new NamedEditor(tui, theme, keys));
				pi.registerFooter(() => Object.assign(new Text("REGISTERED_FOOTER", 0, 0), { dispose: disposed }));
			},
		]);
		await mode.init();
		await runtime.newSession();
		expect(disposed).toHaveBeenCalledOnce();
		await terminal.waitForRender();
		expect(terminal.getViewport().join("\n")).toContain("REGISTERED_EDITOR");
		expect(terminal.getViewport().join("\n")).toContain("REGISTERED_FOOTER");
	});

	it("applies reloaded declarations before session_start", async () => {
		const disposed = vi.fn();
		let frameAtSessionStart = "";
		const { mode, state, harness, terminal } = await createMode([
			(pi) => pi.registerFooter(() => Object.assign(new Text("OLD_FOOTER"), { dispose: disposed })),
		]);
		await mode.init();
		const newExtensions = await createTestExtensionsResult(
			[
				(pi) => {
					pi.registerFooter(() => new Text("NEW_FOOTER", 0, 0));
					pi.registerEditor((tui, theme, keys) => new NamedEditor(tui, theme, keys));
					pi.on("session_start", async () => {
						state.ui.renderNow();
						frameAtSessionStart = (await terminal.flushAndGetViewport()).join("\n");
					});
				},
			],
			harness.tempDir,
		);
		vi.spyOn(harness.session.resourceLoader, "getExtensions").mockReturnValue(newExtensions);
		await state.handleReloadCommand();
		state.ui.renderNow();
		expect(disposed).toHaveBeenCalledOnce();
		expect(frameAtSessionStart).toContain("NEW_FOOTER");
		expect(frameAtSessionStart).not.toContain("REGISTERED_EDITOR");
		expect((await terminal.flushAndGetViewport()).join("\n")).toContain("REGISTERED_EDITOR");
	});

	it("keeps reload blocker even when session_start replaces editor", async () => {
		const blocker = Promise.withResolvers();
		const replacementDone = Promise.withResolvers();
		const { mode, state, terminal } = await createMode([
			(pi) => {
				pi.registerEditor((tui, theme, keys) => new NamedEditor(tui, theme, keys));
				pi.on("session_start", async (ev, ctx) => {
					if (ev.reason !== "reload") return;
					ctx.ui.setEditorComponent((t, th, k) => new NamedEditor(t, th, k));
					replacementDone.resolve(void 0);
					try {
						await blocker.promise;
					} finally {
					}
				});
			},
		]);
		await mode.init();
		const reloadDone = state.handleReloadCommand();
		await replacementDone.promise;
		await vi.waitFor(() => expect(terminal.getViewport().join("\n")).toContain("Reloading"));
		blocker.resolve(void 0);
		await reloadDone;
		state.ui.renderNow();
		expect((await terminal.flushAndGetViewport()).join("\n")).toContain("REGISTERED_EDITOR");
	});

	it("constructs reloaded components with the refreshed theme", async () => {
		const footerThemes: Array<string | undefined> = [];
		const editorColors: string[] = [];
		const { mode, state, harness } = await createMode([
			(pi) => {
				pi.registerFooter((_tui, theme) => {
					footerThemes.push(theme.name);
					return new Text(theme.fg("accent", "footer"));
				});
				pi.registerEditor((tui, theme, keys) => {
					editorColors.push(theme.borderColor("editor"));
					return new NamedEditor(tui, theme, keys);
				});
			},
		]);
		await mode.init();
		harness.settingsManager.setTheme("light");
		await state.handleReloadCommand();
		expect(currentTheme.name).toBe("light");
		expect(footerThemes).toEqual(["dark", "light"]);
		expect(editorColors.at(-1)).toBe(getEditorTheme().borderColor("editor"));
	});

	it("constructs replacement-session components with its theme", async () => {
		let themeSetting = "dark";
		const footerThemes: Array<string | undefined> = [];
		const { mode, runtime } = await createMode(
			[
				(pi) =>
					pi.registerFooter((_tui, theme) => {
						footerThemes.push(theme.name);
						return new Text(theme.fg("accent", "footer"));
					}),
			],
			() => themeSetting,
		);
		await mode.init();
		themeSetting = "light";
		await runtime.newSession();
		expect(currentTheme.name).toBe("light");
		expect(footerThemes).toEqual(["dark", "light"]);
	});

	it("applies a configured theme discovered after the reload color query finishes", async () => {
		let discovered = false;
		const { mode, state, harness } = await createMode([
			(pi) => {
				pi.registerFooter(() => new Text("footer"));
				pi.on("resources_discover", async (event) => {
					if (event.reason !== "reload") return;
					await state.themeController.waitForTerminalColors();
					discovered = true;
					return { themePaths: [themePath] };
				});
			},
		]);
		const themePath = join(harness.tempDir, "discovered.json");
		writeFileSync(themePath, JSON.stringify({ ...lightTheme, name: "discovered" }));
		vi.spyOn(harness.session.resourceLoader, "getThemes").mockImplementation(() => ({
			themes: discovered ? [loadThemeFromPath(themePath)] : [],
			diagnostics: [],
		}));
		await mode.init();
		vi.mocked(state.themeController.waitForTerminalColors).mockRestore();
		harness.settingsManager.setTheme("discovered");
		await state.handleReloadCommand();
		expect(discovered).toBe(true);
		expect(currentTheme.name).toBe("discovered");
	});

	it("keeps an in-memory theme chosen by a reload session_start handler", async () => {
		const { mode, state } = await createMode([
			(pi) => {
				pi.registerFooter(() => new Text("footer"));
				pi.on("session_start", (event, ctx) => {
					if (event.reason === "reload") ctx.ui.setTheme(getThemeByName("light")!);
				});
			},
		]);
		await mode.init();
		await state.handleReloadCommand();
		expect(currentTheme.name).toBe("light");
	});
});
