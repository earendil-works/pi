// The environments plugin's texts people see (decision 65): the machine interface's ticks, as Who may shows them, the
// add dialog's heading of the machines' group, This device's title, and what a refused machine says. Imported by the
// contract and by every facet that renders.

import { defineMessages } from "@earendil-works/p4/v1";

/** The environments plugin's texts, by key. */
export const messages = defineMessages("environments", {
	en: {
		tickUse: "Use",
		tickWork: "Work here",
		machines: "Machines",
		thisDevice: "This device",
		notHere: "This machine is not available here.",
		noUse: "You may not use this machine here.",
		noWork: "Agents may not work on this machine here.",
	},
});
