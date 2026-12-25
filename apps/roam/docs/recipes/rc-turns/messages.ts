// The turns plugin's texts people read.

import { turnsPlugin } from "./plugin.ts";

export const messages = turnsPlugin.messages({
	en: {
		main: "Pi",
		archived: "Archived subagent",
		link: "Link to this message",
	},
});
