// German catalog for pi.search.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/search";

export const catalog = {
	namespace: "pi.search",
	locale: "de",
	messages: {
		cardSearched: "Gesprächsverlauf durchsucht",
		cardSearching: "Gesprächsverlauf wird durchsucht",
		cardRead: "Gesprächsverlauf gelesen",
		cardReading: "Gesprächsverlauf wird gelesen",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
