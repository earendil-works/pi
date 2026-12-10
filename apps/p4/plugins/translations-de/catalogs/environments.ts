// German catalog for pi.environments.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/environments";

export const catalog = {
	namespace: "pi.environments",
	locale: "de",
	messages: {
		plugin: "Rechner",
		tickRead: "Ansehen",
		tickUse: "Verwenden",
		tickWork: "Hier arbeiten",
		machines: "Rechner",
		thisDevice: "Dieses Gerät",
		notHere: "Dieser Rechner ist hier nicht verfügbar.",
		noUse: "Du darfst diesen Rechner hier nicht verwenden.",
		noWork: "Agenten dürfen hier nicht auf diesem Rechner arbeiten.",
		machinesLine: "Die Rechner, auf denen die Sitzungen hier arbeiten dürfen.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
