// German catalog for pi.onboarding.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/onboarding";

export const catalog = {
	namespace: "pi.onboarding",
	locale: "de",
	messages: {
		app: "App bauen",
		place: "App-Werkstatt",
		getStarted: "Loslegen",
		coding: "Mit Pi programmieren",
		codingWhy: "Programmier wie gewohnt, mit einer Sitzung, die dir alles zeigt.",
		build: "App bauen",
		buildWhy: "Bau Schritt für Schritt eine App zum Ausprobieren.",
		start: "Starten",
		restart: "Einstieg neu starten",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
