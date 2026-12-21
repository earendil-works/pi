// French catalog for pi.preferences.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/preferences";

export const catalog = {
	namespace: "pi.preferences",
	locale: "fr",
	messages: {
		saveFailed: "Impossible d’enregistrer votre préférence. Réessayez.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
