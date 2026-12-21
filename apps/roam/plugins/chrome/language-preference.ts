// The language choice, which the chrome's server facet also serves as Chord's `LocaleChoice` (the page's language).
// Kept apart from the theme so a theme declaration edit can still apply with the chrome plugin alone.

import { nul, str, union } from "@earendil-works/pi-roam/v1";
import { chromePlugin } from "./plugin.ts";

/** A language tag, or null to follow the browser's languages. */
export const Language = chromePlugin.preference("language", {
	version: 1,
	schema: union([str({ max: 35, pattern: "^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$" }), nul()]),
	default: null,
});
