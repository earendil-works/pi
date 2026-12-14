// German catalog for pi.identity.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/identity";

export const catalog = {
	namespace: "pi.identity",
	locale: "de",
	messages: {
		// A product name: kept.
		plugin: "Pi Identity",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
