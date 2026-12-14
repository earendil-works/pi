// The person's theme as this browser last saw it: kept in the origin's `localStorage`, so a page starting before its
// connection answers draws (and tells its host) the person's theme at once, not the default first. A hint only: the
// person's preference replaces it as soon as its hold answers.

import { chromePlugin } from "./plugin.ts";
import { Theme } from "./preferences.ts";

/** The person's appearance choice: the values `Theme` takes. */
export type ThemeValue = "system" | "light" | "dark";

/** Where the theme is kept; `localStorage` is the origin's, every plugin's, so the key is the plugin's own name. */
export const REMEMBERED_THEME = chromePlugin.id("remembered-theme");

/** The theme this browser last saw for the person, else `Theme`'s default. */
export function rememberedTheme(): ThemeValue {
	const kept = storage()?.getItem(REMEMBERED_THEME);
	// The device's storage is a trust boundary: anything may be there.
	return kept === "system" || kept === "light" || kept === "dark" ? kept : Theme.default;
}

/** Keeps `theme` for the next page's start. */
export function rememberTheme(theme: ThemeValue): void {
	try {
		storage()?.setItem(REMEMBERED_THEME, theme);
	} catch {
		// Storage full or refused: the next start draws the default until the preference answers, as before.
	}
}

/** The page's localStorage, or `undefined` where the browser refuses it (a sandboxed frame, a private mode). */
function storage(): Storage | undefined {
	try {
		return localStorage;
	} catch {
		return undefined;
	}
}
