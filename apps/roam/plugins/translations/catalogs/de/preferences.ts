// German catalog for pi.preferences.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/preferences";

export const catalog = {
	namespace: "pi.preferences",
	locale: "de",
	messages: {
		saveFailed: "Deine Präferenz konnte nicht gespeichert werden. Versuche es erneut.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
