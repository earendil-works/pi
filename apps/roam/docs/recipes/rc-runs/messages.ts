// The runs plugin's texts people read.

import { runsPlugin } from "./plugin.ts";

export const messages = runsPlugin.messages({
	en: {
		main: "Pi",
		other: "Agent",
		showSteps: "Show steps",
		hideSteps: "Hide steps",
		link: "Link to this message",
	},
});
