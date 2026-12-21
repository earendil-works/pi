import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { KEYBINDINGS, KeybindingsManager, useWindowsKeybindings } from "../src/core/keybindings.ts";

// WSL detection itself is covered by wsl.test.ts; here it is stubbed so the results do not depend on the host.
const mocks = vi.hoisted(() => ({ isWSL: vi.fn<(platform?: NodeJS.Platform, env?: NodeJS.ProcessEnv) => boolean>() }));
vi.mock("../src/utils/wsl.ts", () => ({ isWSL: mocks.isWSL }));

describe("Windows keybinding defaults", () => {
	beforeEach(() => {
		mocks.isWSL.mockReset();
		mocks.isWSL.mockReturnValue(false);
	});

	it("uses Windows keybindings on native Windows", () => {
		expect(useWindowsKeybindings("win32", {})).toBe(true);
	});

	it("uses Windows keybindings in WSL, detected by the shared WSL check", () => {
		mocks.isWSL.mockReturnValue(true);
		const env = { WSL_DISTRO_NAME: "Ubuntu" };
		expect(useWindowsKeybindings("linux", env)).toBe(true);
		expect(mocks.isWSL).toHaveBeenCalledWith("linux", env);
	});

	it("does not use Windows keybindings from WT_SESSION alone", () => {
		expect(useWindowsKeybindings("linux", { WT_SESSION: "session" })).toBe(false);
	});

	it("keeps non-Windows defaults on other platforms", () => {
		expect(useWindowsKeybindings("linux", {})).toBe(false);
		expect(useWindowsKeybindings("darwin", {})).toBe(false);
	});

	it("keeps ctrl+v as a paste key on WSL", async () => {
		if (process.platform !== "linux") return;
		mocks.isWSL.mockReturnValue(true);
		vi.resetModules();
		try {
			const { KEYBINDINGS: wslKeybindings } = await import("../src/core/keybindings.ts");
			expect(wslKeybindings["app.clipboard.pasteImage"].defaultKeys).toEqual(["alt+v", "ctrl+v"]);
		} finally {
			vi.resetModules();
		}
	});

	it("applies the detected defaults consistently", () => {
		const windowsKeybindings = useWindowsKeybindings();
		const nativeWindows = process.platform === "win32";

		expect(KEYBINDINGS["app.clipboard.pasteImage"].defaultKeys).toEqual(
			windowsKeybindings ? ["alt+v", "ctrl+v"] : "ctrl+v",
		);
		expect(KEYBINDINGS["tui.altScreen.search"].defaultKeys).toBe(windowsKeybindings ? "ctrl+f" : "ctrl+shift+f");
		expect(KEYBINDINGS["app.message.followUp"].defaultKeys).toBe(windowsKeybindings ? "ctrl+q" : "alt+enter");
		expect(KEYBINDINGS["app.model.cycleBackward"].defaultKeys).toBe(windowsKeybindings ? "alt+p" : "shift+ctrl+p");
		expect(KEYBINDINGS["tui.editor.undo"].defaultKeys).toBe(
			nativeWindows ? "ctrl+z" : windowsKeybindings ? "alt+z" : "ctrl+-",
		);
		expect(KEYBINDINGS["tui.altScreen.previousPrompt"].defaultKeys).toBe("ctrl+shift+up");
		expect(KEYBINDINGS["tui.altScreen.nextPrompt"].defaultKeys).toBe("ctrl+shift+down");
		expect(KEYBINDINGS["tui.altScreen.previousAssistant"].defaultKeys).toBe("ctrl+up");
		expect(KEYBINDINGS["tui.altScreen.nextAssistant"].defaultKeys).toBe("ctrl+down");
		expect(KEYBINDINGS["app.message.dequeue"].defaultKeys).toBe(windowsKeybindings ? "alt+q" : "alt+up");
	});
});

describe("KeybindingsManager file loading", () => {
	it("reports a parse error in keybindings.json and falls back to defaults", () => {
		const dir = mkdtempSync(join(tmpdir(), "pi-keybindings-"));
		try {
			const path = join(dir, "keybindings.json");
			writeFileSync(path, '{"app.exit": ["ctrl+q"],}\n');
			const manager = KeybindingsManager.create(dir);
			expect(manager.getLoadError()).toMatch(`Invalid keybindings file ${path}: `);
			expect(manager.getKeys("app.exit")).toEqual(["ctrl+d"]);

			writeFileSync(path, '{"app.exit": ["ctrl+q"]}\n');
			manager.reload();
			expect(manager.getLoadError()).toBeUndefined();
			expect(manager.getKeys("app.exit")).toEqual(["ctrl+q"]);

			writeFileSync(path, "[]\n");
			manager.reload();
			expect(manager.getLoadError()).toBe(`Invalid keybindings file ${path}: expected a JSON object`);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
