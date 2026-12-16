// The canvas plugin's texts people see: its ticks' labels and the refusals a person can cause.

import { canvasPlugin } from "./plugin.ts";

/** The canvas plugin's texts, by key. */
export const messages = canvasPlugin.messages({
	en: {
		plugin: "Canvas",
		kindTitle: "Board",
		tickRead: "Look",
		tickDraw: "Draw",
		tickWipe: "Clear the board",
		fullItems: (max: number) => `This board holds ${max.toLocaleString("en")} items at most: erase some first.`,
		fullPoints: "This board holds no more pencil strokes: erase some first.",
		notText: "Only a text's words can be changed.",
		noSession: "A board's selection goes to the agent of the session the board is in: this one is in none.",
		mayNotSend: "You may not send messages to this session's agent.",
		itemsGone: "The items you selected are no longer on the board.",
	},
});
