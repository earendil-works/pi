// The harness plugin's texts people see: the refusals a person or an agent can cause on a session's worker, and the
// agents' tool cards.

import { harnessPlugin } from "./plugin.ts";

/** The harness plugin's texts, by key. */
export const messages = harnessPlugin.messages({
	en: {
		workEnded: "This session's work ended: it was archived or removed.",
		cardArchivedPlace: "Archived a place",
		cardArchivedTimes: (count: number) => (count === 1 ? "Archived one" : `Archived ${count}`),
		cardArchiving: "Archiving",
		cardHandoff: "Context handoff",
		cardHandingOff: "Handing off context",
		cardHandoffTimes: (count: number) => (count === 1 ? "Context handoff" : `${count} context handoffs`),
		cardMovedPlace: "Moved a place",
		cardMovedThing: "Moved a thing",
		cardMovedTimes: (count: number) => (count === 1 ? "Moved one" : `Moved ${count}`),
		cardMoving: "Moving",
		cardOpen: "Open",
		notAvailable: "Not available",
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
		cardShowedSomething: "Showed something",
		cardShowedThings: (count: number) => (count === 1 ? "Showed a thing" : `Showed ${count} things`),
		cardShowing: "Showing a thing",
		cardShown: "shown",
	},
});
