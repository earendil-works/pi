// The browser's own prompt that makes an app of Pi (`beforeinstallprompt`: Chrome, Edge and their kin), kept from the
// page's start: the browser offers it once, often before any plugin's code runs. A head script (`PageHeadScripts`,
// every page) keeps it on `window`, where it also outlives an apply; `install-prompt.ts` asks for it there.

import { chromePlugin } from "./plugin.ts";

/** Where the head script keeps the event, and the name of the event that says it came or went. */
export const INSTALL_PROMPT = chromePlugin.id("install-prompt");

/** The head script (see the file's head). The browser shows no bar of its own for it: Pi's settings offer it. Installed another way, the offer is over. */
export const INSTALL_PROMPT_SCRIPT = `addEventListener("beforeinstallprompt", (event) => {
	event.preventDefault();
	window[${JSON.stringify(INSTALL_PROMPT)}] = event;
	dispatchEvent(new Event(${JSON.stringify(INSTALL_PROMPT)}));
});
addEventListener("appinstalled", () => {
	delete window[${JSON.stringify(INSTALL_PROMPT)}];
	dispatchEvent(new Event(${JSON.stringify(INSTALL_PROMPT)}));
});`;
