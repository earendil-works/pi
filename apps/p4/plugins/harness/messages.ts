// The harness plugin's texts people see: the refusals a person or an agent can cause on a session's worker, the
// agents' tool cards, the agent tools' heading and code mode's Settings.

import { formatNumber } from "@earendil-works/p4/v1";
import { harnessPlugin } from "./plugin.ts";

/** The harness plugin's texts, by key. */
export const messages = harnessPlugin.messages({
	en: {
		workEnded: "This session's work ended: it was archived or removed.",
		// The heading a place's Settings groups every kind giving the agents tools under.
		agentTools: "Agent tools",
		// A tool switches kind's ticks and Settings (`toolSwitches`, `switchesPage`).
		tickSwitchesRead: "See which tools are on",
		tickSwitchesUse: "Use the tools that are on",
		tickSwitchesEdit: "Switch tools on and off",
		switchesNote: "The tools the agents here and below get. Off, a tool is not offered to them.",
		switchesHidden: "Disabled here: agents here and below get none of these tools.",
		switchesManage: "Manage these tools",
		switchesManageLine: "Agents may make these switches in a place, read them and switch them.",
		placesTitle: "Places and things",
		codemodeTitle: "Code mode",
		// What hiding code mode from above means at a place (`thingPage`'s `hiddenLine`).
		codemodeHidden: "Disabled here: agents here and below get no code mode.",
		tickCodemodeRead: "See whether code mode is on",
		tickCodemodeUse: "Use code mode when it is on",
		tickCodemodeEdit: "Switch code mode and change its budget",
		codemodeNote: "Scripts the agents here write to call their tools.",
		codemodeSwitch: "Code mode",
		codemodeSwitchLine: "Without it, the agents get only the tools offered to them directly.",
		codemodeBudget: "Output budget",
		codemodeBudgetLine: "What a script returns at most, unless the script asks for another budget.",
		tokens: (count: number) => `${formatNumber(count)} tokens`,
		cardArchivedPlace: "Archived a place",
		cardArchivedTimes: (count: number) => (count === 1 ? "Archived one" : `Archived ${count}`),
		cardArchiving: "Archiving",
		cardMovedPlace: "Moved a place",
		cardMovedThing: "Moved a thing",
		cardMovedTimes: (count: number) => (count === 1 ? "Moved one" : `Moved ${count}`),
		cardMoving: "Moving",
		cardRemovedPlace: "Removed a place",
		cardRemovedThing: "Removed a thing",
		cardRemovedTimes: (count: number) => (count === 1 ? "Removed one" : `Removed ${count}`),
		cardRemoving: "Removing",
		cardRenamed: "Renamed to",
		cardRenamedTimes: (count: number) => (count === 1 ? "Renamed once" : `Renamed ${count} times`),
		cardRenaming: "Renaming to",
		cardRestoredPlace: "Restored a place",
		cardRestoredTimes: (count: number) => (count === 1 ? "Restored one" : `Restored ${count}`),
		cardRestoring: "Restoring",
		cardShowed: "Showed a thing",
		itemShown: "Shown",
		cardShowedSomething: "Showed something",
		cardShowedThings: (count: number) => (count === 1 ? "Showed a thing" : `Showed ${count} things`),
		cardShowing: "Showing a thing",
	},
});
