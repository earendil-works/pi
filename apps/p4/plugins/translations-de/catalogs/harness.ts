// German catalog for pi.harness.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/harness";

export const catalog = {
	namespace: "pi.harness",
	locale: "de",
	messages: {
		notAvailable: "Nicht verfügbar",
		workEnded: "Die Arbeit dieser Sitzung ist beendet: Sie wurde archiviert oder entfernt.",
		cardArchivedPlace: "Einen Ort archiviert",
		cardArchivedTimes: (count: number) => (count === 1 ? "Einen archiviert" : `${count} archiviert`),
		cardArchiving: "Wird archiviert",
		cardHandoff: "Kontextübergabe",
		cardHandingOff: "Kontext wird übergeben",
		cardHandoffTimes: (count: number) => (count === 1 ? "Kontextübergabe" : `${count} Kontextübergaben`),
		cardMovedPlace: "Einen Ort verschoben",
		cardMovedThing: "Ein Ding verschoben",
		cardMovedTimes: (count: number) => (count === 1 ? "Eines verschoben" : `${count} verschoben`),
		cardMoving: "Wird verschoben",
		cardOpen: "Öffnen",
		cardRemovedPlace: "Einen Ort entfernt",
		cardRemovedThing: "Ein Ding entfernt",
		cardRemovedTimes: (count: number) => (count === 1 ? "Eines entfernt" : `${count} entfernt`),
		cardRemoving: "Wird entfernt",
		cardRenamed: "Umbenannt in",
		cardRenamedTimes: (count: number) => (count === 1 ? "Einmal umbenannt" : `${count}-mal umbenannt`),
		cardRenaming: "Wird umbenannt in",
		cardRestoredPlace: "Einen Ort wiederhergestellt",
		cardRestoredTimes: (count: number) => (count === 1 ? "Einen wiederhergestellt" : `${count} wiederhergestellt`),
		cardRestoring: "Wird wiederhergestellt",
		cardShowed: "Ein Ding angezeigt",
		cardShowedSomething: "Etwas angezeigt",
		cardShowedThings: (count: number) => (count === 1 ? "Ein Ding angezeigt" : `${count} Dinge angezeigt`),
		cardShowing: "Ein Ding wird angezeigt",
		cardShown: "angezeigt",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
