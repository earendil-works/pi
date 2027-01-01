// What an icon of Pi on an iPhone's home screen does before anything else on its page (docs/page.md, "On a device's home
// screen"). iOS gives each icon storage of its own, so a new one holds no sign-in: its address carries a one-time start,
// `/#home-screen=<secret>`, at every opening. Without a sign-in the icon goes on to the sign-in plugin's page, which
// signs it in by that; signed in, and with a start that doesn't work any more, Pi's page stays as it is.
//
// The secret leaves the address at once, whoever opens it, before a plugin's script runs: no link copied from the page,
// history entry or report has it. The browser itself still tells a script of this document where it was opened
// (`performance`'s navigation entry), which a plugin, trusted code on the page, could read while the start is unused.

import { HOME_SCREEN_PATH, HOME_SCREEN_START, SIGN_IN_STORAGE } from "./app.ts";

/** The fragment before the secret. */
const START = `#${HOME_SCREEN_START}=`;

/**
 * Where a window keeps that it is an icon of Pi's (`sessionStorage`): what it says signed out (`web/signed-out.tsx`). An
 * app of a plugin's own that shows Pi's page opened elsewhere, and is none.
 */
export const PI_ICON = "pi-roam.home-screen";

/** The script, first in every page's head. */
export const HOME_SCREEN_HEAD = `(() => {
	const isStart = location.hash.startsWith(${JSON.stringify(START)});
	const start = location.hash.slice(${START.length});
	if (isStart) history.replaceState(history.state, "", location.pathname + location.search);
	if (navigator.standalone !== true || top !== window) return;
	if (location.pathname + location.search + location.hash === "/") sessionStorage.setItem(${JSON.stringify(PI_ICON)}, "");
	if (!isStart || localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) !== null) return;
	document.documentElement.hidden = true;
	location.replace(${JSON.stringify(`${HOME_SCREEN_PATH}open#`)} + start);
})();`;
