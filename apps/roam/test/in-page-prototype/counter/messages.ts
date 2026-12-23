// The counter plugin's texts people read: its ticks' labels, its kind's and view's titles, its button.

import { counterPlugin } from "./plugin.ts";

export const messages = counterPlugin.messages({
	en: {
		kindTitle: "Counter",
		view: "Count",
		tickRead: "Read",
		tickWrite: "Count",
		increment: "+1",
	},
});
