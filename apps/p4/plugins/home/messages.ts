// The home plugin's texts people see: the app's title, the welcome, the groups' labels, the Machines card and the About
// Radius card.

import { homePlugin } from "./plugin.ts";

/** The home plugin's texts, by key. */
export const messages = homePlugin.messages({
	en: {
		plugin: "Home",
		app: "Home",
		welcome: (name: string) => `Welcome, ${name}`,
		setUp: "Set up this Pi",
		apps: "Apps",
		machinesTitle: "Machines",
		machinesWhy:
			"Where your agents work: this computer, others you reach over SSH, and your Radius machines. Add more " +
			"later from Settings.",
		machineReady: "Ready",
		machineUnavailable: "Unavailable",
		addMachine: "Add a machine",
		radiusMachines: "Sign in to Radius for your Radius machines",
		aboutRadius: "About Radius",
		aboutRadiusText: "Reach this Pi from anywhere, sign in with your account, and share workspaces.",
	},
});
