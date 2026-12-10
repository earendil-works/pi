// German catalog for pi.harness.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/harness";

export const catalog = {
	namespace: "pi.harness",
	locale: "de",
	messages: {
		notAvailable: "Nicht verfügbar",
		workEnded: "Die Arbeit dieser Sitzung ist beendet: Sie wurde archiviert oder entfernt.",
		cardOpen: "Öffnen",
		cardRemovedPlace: "Einen Ort entfernt",
		cardRemovedThing: "Ein Ding entfernt",
		cardRemovedTimes: (count: number) => (count === 1 ? "Eines entfernt" : `${count} entfernt`),
		cardRemoving: "Wird entfernt",
		cardRenamed: "Umbenannt in",
		cardRenamedTimes: (count: number) => (count === 1 ? "Einmal umbenannt" : `${count}-mal umbenannt`),
		cardRenaming: "Wird umbenannt in",
		cardShowed: "Ein Ding angezeigt",
		cardShowedSomething: "Etwas angezeigt",
		cardShowedThings: (count: number) => (count === 1 ? "Ein Ding angezeigt" : `${count} Dinge angezeigt`),
		cardShowing: "Ein Ding wird angezeigt",
		cardShown: "angezeigt",
		cardShownTo: (name: string) => `angezeigt für ${name}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
