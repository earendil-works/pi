// The environments plugin's texts people see (decision 65): the machine interface's ticks' labels, the add dialog's
// heading of the machines' group, This device's title, and what a refused machine says. Imported by the contract and by
// every facet that renders.

import { environmentsPlugin } from "./plugin.ts";

/** The environments plugin's texts, by key. */
export const messages = environmentsPlugin.messages({
	en: {
		// The plugin's title (its `pluginTitle`: the Plugins page, the add sheet's rows).
		plugin: "Machines",
		tickRead: "See",
		tickUse: "Use",
		tickWork: "Work here",
		machines: "Machines",
		thisDevice: "This device",
		notHere: "This machine is not available here.",
		noUse: "You may not use this machine here.",
		noWork: "Agents may not work on this machine here.",
		machinesLine: "The machines the sessions here may work on.",
	},
});
