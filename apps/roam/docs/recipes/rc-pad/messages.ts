// The pad plugin's texts people read: its ticks' labels, its kind's and view's titles, the editor's label, its item in a
// tab's menu.

import { padPlugin } from "./plugin.ts";

export const messages = padPlugin.messages({
	en: {
		kindTitle: "Pad",
		view: "Pad",
		tickRead: "Read",
		tickWrite: "Write",
		text: "Text",
		openAlone: "Open on its own",
	},
});
