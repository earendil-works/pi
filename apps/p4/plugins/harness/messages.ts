// The harness plugin's texts people see: the refusals a person or an agent can cause on a session's worker, and the
// cards of the agents' things tools (open, rename, remove).

import { harnessPlugin } from "./plugin.ts";

/** The harness plugin's texts, by key. */
export const messages = harnessPlugin.messages({
	en: {
		workEnded: "This session's work ended: it was archived or removed.",
		cardOpen: "Open",
		notAvailable: "Not available",
		cardRemovedPlace: "Removed a place",
		cardRemovedThing: "Removed a thing",
		cardRemovedTimes: (count: number) => (count === 1 ? "Removed one" : `Removed ${count}`),
		cardRemoving: "Removing",
		cardRenamed: "Renamed to",
		cardRenamedTimes: (count: number) => (count === 1 ? "Renamed once" : `Renamed ${count} times`),
		cardRenaming: "Renaming to",
		cardShowed: "Showed a thing",
		cardShowedSomething: "Showed something",
		cardShowedThings: (count: number) => (count === 1 ? "Showed a thing" : `Showed ${count} things`),
		cardShowing: "Showing a thing",
		cardShown: "shown",
		cardShownTo: (name: string) => `shown to ${name}`,
	},
});
