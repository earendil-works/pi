// German catalog for pi.harness.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/harness";

export const catalog = {
	namespace: "pi.harness",
	locale: "de",
	messages: {
		workEnded: "Die Arbeit dieser Sitzung ist beendet: Sie wurde archiviert oder entfernt.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
