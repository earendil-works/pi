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
		switchesManage: "Agents pick their own tools",
		switchesManageLine:
			"Where a person made them Admin, agents can switch these tools on or off, including ones turned off here.",
		placesTitle: "Places and things",
		// The places and things tools' Settings (`switchesPage`): the note, what hiding it means, a row per switch.
		placesNote:
			"Agents find places and things, show things to the people in the session, rename, move, archive or delete them, and ask people questions or for a role.",
		placesHidden: "Disabled here: agents here and below get no tools for places and things.",
		placesThings: "List things",
		placesWorkspaces: "List places",
		placesOpen: "Show things to people",
		placesOpenLine: "They open beside the conversation.",
		placesRename: "Rename",
		placesRenameLine: "The session, a place or a thing.",
		placesRemove: "Delete places and things",
		placesRemoveLine: "For good: nothing comes back.",
		placesArchive: "Archive places",
		placesRestore: "Restore archived places",
		placesMove: "Move places and things",
		placesPreviewMove: "Preview a move",
		placesPreviewMoveLine: "Moves nothing.",
		placesAsk: "Ask people questions",
		placesAskRole: "Ask for a role",
		placesAskRoleLine: "Nothing changes until an Admin approves.",
		placesRequest: "Ask people to make a thing",
		placesRequestSchema: "Read what a request may suggest",
		placesRequests: "List requests",
		placesWithdraw: "Withdraw requests",
		codemodeTitle: "Code mode",
		// What hiding code mode from above means at a place (`thingPage`'s `hiddenLine`).
		codemodeHidden: "Disabled here: agents here and below get no code mode.",
		tickCodemodeRead: "See whether code mode is on",
		tickCodemodeUse: "Use code mode when it is on",
		tickCodemodeEdit: "Switch code mode and change its budget",
		codemodeNote:
			"Agents call their tools from small scripts they write: many calls in one step, only what they need back. Most tools are reached this way.",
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
