// The dice plugin's texts people read: its tools' set in Settings, a row per switch.

import { dicePlugin } from "./plugin.ts";

export const messages = dicePlugin.messages({
	en: {
		toolsTitle: "Dice tools",
		toolsNote: "Agents can roll dice and pick at random.",
		toolsHidden: "Disabled here: agents here and below get no dice tools.",
		toolRoll: "Roll dice",
		toolPick: "Pick one of several",
	},
});
