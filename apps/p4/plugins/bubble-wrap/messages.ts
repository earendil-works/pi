// The bubble wrap plugin's texts people read: its kind's and view's titles, its ticks' labels, the sheet's texts.

import { bubbleWrapPlugin } from "./plugin.ts";

export const messages = bubbleWrapPlugin.messages({
	en: {
		kindTitle: "Bubble wrap",
		view: "Sheet",
		tickRead: "See",
		tickPop: "Pop",
		bubble: (index: number) => `Bubble ${index}`,
		fresh: "New sheet",
		soundOn: "Sound on",
		soundOff: "Sound off",
		left: (left: number, all: number) => `${left} of ${all} left`,
		allPopped: "All popped. New sheet?",
		you: (name: string) => `${name} (you)`,
		someone: "Someone",
		agent: "Agent",
	},
});
