// German catalog for pi.git.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/git";

export const catalog = {
	namespace: "pi.git",
	locale: "de",
	messages: {
		failed: (words: string) => `Git ist fehlgeschlagen: ${words}`,
		badRevision:
			"Die Revisionen dieser Auswahl sind nicht mehr im Repository. Aktualisiere, um die aktuellen zu sehen.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
