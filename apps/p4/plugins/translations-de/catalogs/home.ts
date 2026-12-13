// German catalog for pi.home.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/home";

export const catalog = {
	namespace: "pi.home",
	locale: "de",
	messages: {
		plugin: "Startseite",
		app: "Startseite",
		apps: "Apps",
		aboutRadius: "Über Radius",
		aboutRadiusText: "Erreiche dieses Pi von überall, melde dich mit deinem Konto an und teile Arbeitsbereiche.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
