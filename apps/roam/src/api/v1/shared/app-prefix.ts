// Where the installed app lives on Android (docs/page.md, "Installable and offline").

/**
 * The prefix of the addresses in the installed app's window on Android: the server answers the page's and the plugins'
 * paths under it too (Chord's `mirror`), so `/pwa/w/<id>` is `/w/<id>` and `/pwa/x/<plugin>/…` is `/x/<plugin>/…`.
 * Android's manifest (`src/installable.ts`) starts there; the service worker, which imports nothing, names it itself.
 */
export const APP_PREFIX = "/pwa";

/**
 * The first segments of the paths served under the prefix: the page's (`routeOf`: home, its piece, a workspace's, an
 * arrival address) and the plugins' own. Nothing else has a second address, above all not the base's sign-in and invite
 * routes (`/_pi-roam/`): the desktop apps refuse a link to those by its path.
 */
export const APP_PATHS: readonly string[] = ["", "-", "w", "at", "x"];

/**
 * Whether a browser is Chromium on Android (Chrome, Edge, Samsung Internet), asked of its `navigator.userAgent` and
 * `navigator.platform` with a space between. The second is Android's also with "Desktop site" on, where the first says
 * Linux (measured in Chrome 149 and 159).
 */
export const CHROMIUM_ON_ANDROID = /^(?=.* Chrome\/).*(?:Android|Linux armv81)/;

/**
 * `address` (a path, with its query or without) as the page spells it: without the prefix where the server takes it off
 * too (`APP_PATHS`, compared as sent, `""` the root alone), else as it is. So an address that answers nothing under the
 * prefix is never turned into the one that does without it.
 */
export function pageAddress(address: string): string {
	if (!address.startsWith(APP_PREFIX)) return address;
	const [path = ""] = address.split("?", 1);
	const own = path.slice(APP_PREFIX.length) || "/";
	const [before, first = "", ...rest] = own.split("/");
	// `/pwax` is another path, `//x` no root.
	if (before !== "" || !APP_PATHS.includes(first) || (first === "" && rest.length > 0)) return address;
	return own + address.slice(path.length);
}
