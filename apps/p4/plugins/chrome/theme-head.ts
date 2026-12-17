// The person's theme before the page's first paint: a head script (`PageHeadScripts`, every page) that reads the theme
// this browser last saw (`remembered-theme.ts`) and sets it on `<html>`, with the browser's bar colour to match, before
// the plugins' code runs. Without it the first frame followed the device (dark on a phone in dark mode), and a light
// preference showed only once `AppearanceHold` ran: a flash of dark at every page load (a tab Android had dropped from
// memory, a reload for new code).

import { REMEMBERED_THEME } from "./remembered-theme.ts";

/**
 * The browser's bar colour per theme: the `pi` brand's canvas, as the page head's `theme-color` tags give it per
 * device scheme (the base's `INSTALLABLE_HEAD`).
 */
export const THEME_COLORS = { light: "#fcfcfc", dark: "#1b1b1b" } as const;

/** Marks the `theme-color` tag the person's theme sets, ahead of the head's two by the device's scheme. */
export const CHOSEN_THEME_COLOR = "data-chosen-theme-color";

/**
 * The head script: a light or dark theme kept for the person goes onto `<html>` (`data-color-scheme`, what the styles
 * follow) and into a `theme-color` tag of its own, first in the head (the browser takes the first that applies);
 * System, or nothing kept, leaves both to the device.
 */
export const THEME_HEAD_SCRIPT = `(() => {
	let theme;
	try {
		theme = localStorage.getItem(${JSON.stringify(REMEMBERED_THEME)});
	} catch {
		return;
	}
	if (theme !== "light" && theme !== "dark") return;
	document.documentElement.dataset.colorScheme = theme;
	const color = document.createElement("meta");
	color.name = "theme-color";
	color.content = ${JSON.stringify(THEME_COLORS)}[theme];
	color.setAttribute(${JSON.stringify(CHOSEN_THEME_COLOR)}, "");
	document.head.prepend(color);
})();`;
