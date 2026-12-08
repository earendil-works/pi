// The home plugin's texts people see (decision 65): the app's title, the first-login card and the About Radius card.

import { homePlugin } from "./plugin.ts";

/** The home plugin's texts, by key. */
export const messages = homePlugin.messages({
	en: {
		plugin: "Home",
		app: "Home",
		apps: "Apps",
		aboutRadius: "About Radius",
		aboutRadiusText:
			"Radius connects this Pi to the internet: you reach it from anywhere, sign in with your account, " +
			"and share workspaces with others.",
	},
});
