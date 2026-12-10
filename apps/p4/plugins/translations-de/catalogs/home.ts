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
		aboutRadiusText:
			"Radius verbindet dieses Pi mit dem Internet: Du erreichst es von überall, meldest dich mit deinem Konto an und teilst Arbeitsbereiche mit anderen.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
