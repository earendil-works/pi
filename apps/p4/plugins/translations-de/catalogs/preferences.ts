// German catalog for pi.preferences.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/preferences";

export const catalog = {
	namespace: "pi.preferences",
	locale: "de",
	messages: {
		saveFailed: "Deine Einstellung konnte nicht gespeichert werden. Versuche es erneut.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
