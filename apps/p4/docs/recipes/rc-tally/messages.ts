// The tally plugin's texts people read: its ticks' labels, its titles, its view's texts, its refusals.

import { tallyPlugin } from "./plugin.ts";

export const messages = tallyPlugin.messages({
	en: {
		plugin: "Tallies",
		kindTitle: "Tally",
		view: "Count",
		tickRead: "Read",
		tickWrite: "Count",
		tickEdit: "Edit",
		tickClear: "Reset",
		add: "+1",
		goal: "Goal",
		goalOf: (goal: number) => `Goal: ${goal}`,
		progress: (count: number, goal: number) => `${count} of ${goal}`,
		noGoal: "No goal",
		reached: (count: number) => `${count} · goal reached`,
		loading: "Loading…",
		readOnly: "You may see this tally, not count.",
		cardCounted: "Counted",
		cardCountedTimes: (count: number) => (count === 1 ? "Counted once" : `Counted ${count} times`),
		countIt: "Count it",
	},
});
