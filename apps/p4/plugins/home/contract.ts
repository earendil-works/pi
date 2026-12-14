// The home plugin's app token (target §21, "Home"): what the page registers the home app under, what the server offers
// as the install's default, and what other plugins name it by. Data only (`@earendil-works/p4/v1/home`): every facet
// imports it.

import { homePlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** The home app (`pi.home.app`), a global app drawing home as a launcher. */
export const HomeApp = homePlugin.app("app");
