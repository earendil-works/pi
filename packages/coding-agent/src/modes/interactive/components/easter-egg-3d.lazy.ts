import { type TUI, TuiAltScreen } from "@earendil-works/pi-tui";
import type { EasterEgg3d } from "./easter-egg-3d.ts";

/**
 * Plays a 3D easter egg (see easter-egg-3d.ts), which loads on first use. Only fullscreen mode can show it, because
 * it dissolves the rendered screen. The screen is captured before loading. Returns false when it cannot play.
 */
function playEasterEgg3d(tui: TUI, egg: EasterEgg3d): boolean {
	if (!(tui instanceof TuiAltScreen)) return false;
	if (tui.hasOverlay()) return true;
	const screen = tui.getScreenLines();
	import("./easter-egg-3d.ts").then(
		(module) => module.playEasterEgg3d(tui, screen, egg),
		() => {},
	);
	return true;
}

/** Plays the 3D pi logo, lifting off the header logo whose top-left cell is at `column`, `row`. */
export function playPiLogo3d(tui: TUI, column: number, row: number): void {
	playEasterEgg3d(tui, { kind: "pi-logo", column, row });
}

/**
 * Plays the Pi → Radius morph. Its sign-up offer calls `onLogin`; without `onLogin` it makes no offer. Returns false
 * when it cannot play, also while an overlay is open, so a one-time intro can wait for a later start.
 */
export function playRadius3d(tui: TUI, onLogin: (() => void) | undefined): boolean {
	if (tui.hasOverlay()) return false;
	return playEasterEgg3d(tui, { kind: "radius", onLogin });
}

/** Plays the 3D Armin. Returns false when it cannot play, so the caller can fall back to the inline version. */
export function playArmin3d(tui: TUI): boolean {
	return playEasterEgg3d(tui, { kind: "armin" });
}
