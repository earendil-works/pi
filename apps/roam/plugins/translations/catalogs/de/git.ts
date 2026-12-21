// German catalog for pi.git.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/git";

export const catalog = {
	namespace: "pi.git",
	locale: "de",
	messages: {
		failed: (words: string) => `Git ist fehlgeschlagen: ${words}`,
		badRevision: "Diese Auswahl gehört nicht mehr zu den Revisionen des Repositorys: Aktualisiere die Ansicht.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
