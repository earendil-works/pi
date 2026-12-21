// Personal preferences owned by the chrome.

import { oneOf } from "@earendil-works/pi-roam/v1";
import { chromePlugin } from "./plugin.ts";

/** The person's appearance choice, not the scheme resolved by the device. */
export const Theme = chromePlugin.preference<"system" | "light" | "dark">("theme", {
	version: 1,
	schema: oneOf("system", "light", "dark"),
	default: "system",
});
