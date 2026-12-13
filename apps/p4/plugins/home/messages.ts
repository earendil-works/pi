// The home plugin's texts people see: the app's title, the tiles' heading and the About Radius card.

import { homePlugin } from "./plugin.ts";

/** The home plugin's texts, by key. */
export const messages = homePlugin.messages({
	en: {
		plugin: "Home",
		app: "Home",
		apps: "Apps",
		aboutRadius: "About Radius",
		aboutRadiusText: "Reach this Pi from anywhere, sign in with your account, and share workspaces.",
	},
});
