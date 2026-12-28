/**
 * TUI config selector for `pi config` command
 */

import { ProcessTerminal, setKeybindings, type TUI, TuiMainScreen } from "@earendil-works/pi-tui";
import { KeybindingsManager } from "../core/keybindings.ts";
import type { SettingsManager } from "../core/settings-manager.ts";
import { ConfigSelectorComponent, type ScopedResolvedPaths } from "../modes/interactive/components/config-selector.ts";
import { initTheme, stopThemeWatcher } from "../modes/interactive/theme/theme.ts";
import { flushStdout } from "../utils/flush-stdout.ts";

export interface ConfigSelectorOptions {
	resolvedPaths: ScopedResolvedPaths;
	settingsManager: SettingsManager;
	cwd: string;
	agentDir: string;
	writeScope: "global" | "project";
	projectModeAvailable: boolean;
}

/** Show TUI config selector and return when closed */
export async function selectConfig(options: ConfigSelectorOptions): Promise<void> {
	// Initialize theme before showing TUI
	initTheme(options.settingsManager.getTheme(), true);
	setKeybindings(KeybindingsManager.create(options.agentDir));

	return new Promise((resolve) => {
		const ui: TUI = new TuiMainScreen(
			new ProcessTerminal(),
			options.settingsManager.getShowHardwareCursor(),
			options.agentDir,
			options.settingsManager.getCursorStyle(),
		);
		ui.setCursorColor(options.settingsManager.getCursorColor());
		ui.setClearOnShrink(options.settingsManager.getClearOnShrink());
		let resolved = false;
		// The caller exits right after; flush the TUI's terminal mode resets first (#12133).
		const stopUi = (): Promise<void> => {
			ui.stop();
			stopThemeWatcher();
			return flushStdout();
		};

		const selector = new ConfigSelectorComponent(
			options.resolvedPaths,
			options.settingsManager,
			options.cwd,
			options.agentDir,
			() => {
				if (!resolved) {
					resolved = true;
					void stopUi().then(resolve);
				}
			},
			() => {
				void stopUi().then(() => process.exit(0));
			},
			() => ui.requestRender(),
			ui.terminal.rows,
			options.writeScope,
			options.projectModeAvailable,
		);

		ui.addChild(selector);
		ui.setFocus(selector.getResourceList());
		ui.start();
	});
}
