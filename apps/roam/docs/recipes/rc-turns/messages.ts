// The turns plugin's texts people read.

import { turnsPlugin } from "./plugin.ts";

export const messages = turnsPlugin.messages({
	en: {
		main: "Pi",
		other: "Agent",
		showSteps: "Show steps",
		hideSteps: "Hide steps",
		link: "Link to this message",
	},
});
