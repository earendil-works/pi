// What the installed app's window on Android writes before the page's addresses (docs/page.md, "Installable and
// offline"). The app's scope there is `APP_PREFIX`, under which the server answers the page's paths too, and a load
// outside an app's scope shows a browser's bar in its window: so the window's history is written under the prefix.
// Nothing else sees it: the page's address is read without it (`pageAddress`), and a link is written without it, so a
// copied one is the address everyone has.

import { APP_PREFIX, CHROMIUM_ON_ANDROID, pageAddress } from "../shared/app-prefix.ts";

/** What tells the installed app's window: its display mode, whether it is a frame, and its browser. */
export type AppWindow = {
	readonly top: unknown;
	readonly navigator: { readonly userAgent: string; readonly platform: string };
	matchMedia(query: string): { readonly matches: boolean };
};

/**
 * What `window`, loaded at the path `loaded`, writes before the page's own addresses: the prefix in the installed app on
 * Android, else nothing. A tab can be at an address under the prefix (a link the app's browser opened there), and so can
 * an app on another system, whose scope is the whole Pi: both take it off. An app's window on Android that started
 * outside it is another app's. A frame's display mode is its window's, whose scope its loads don't leave.
 */
export function writtenPrefix(window: AppWindow, loaded: string): string {
	const { userAgent, platform } = window.navigator;
	// Not "standalone": an app's window can be in full screen as its document loads.
	const isApp = window.top === window && !window.matchMedia("(display-mode: browser)").matches;
	const isHere = pageAddress(loaded) !== loaded && CHROMIUM_ON_ANDROID.test(`${userAgent} ${platform}`);
	return isApp && isHere ? APP_PREFIX : "";
}
