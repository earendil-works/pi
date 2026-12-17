// German catalog for pi.docs.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/docs";

export const catalog = {
	namespace: "pi.docs",
	locale: "de",
	messages: {
		kindTitle: "Dokumentation",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
