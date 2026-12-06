// The home plugin's texts people see (decision 65): the app's title, the first-login card and the About Radius card.

import { homePlugin } from "./plugin.ts";

/** The home plugin's texts, by key. */
export const messages = homePlugin.messages({
	en: {
		plugin: "Home",
		app: "Home",
		apps: "Apps",
		firstLogin: "Sign in to a model provider to start",
		firstLoginWhy: "Your agents need a model to work with. Sign in once here and every app on this Pi can use it.",
		firstLoginMember: "No model provider yet: the owner of this Pi signs in to one.",
		signIn: "Sign in",
		aboutRadius: "About Radius",
		aboutRadiusText:
			"Radius connects this Pi to the internet: you reach it from anywhere, sign in with your account, " +
			"and share workspaces with others.",
	},
});
