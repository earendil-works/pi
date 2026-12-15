// German catalog for pi.home.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/home";

export const catalog = {
	namespace: "pi.home",
	locale: "de",
	messages: {
		plugin: "Startseite",
		app: "Startseite",
		welcome: (name: string) => `Willkommen, ${name}`,
		setUp: "Dieses Pi einrichten",
		apps: "Apps",
		machinesTitle: "Rechner",
		machinesWhy:
			"Wo deine Agenten arbeiten: dieser Computer, andere, die du über SSH erreichst, und deine Radius-Rechner. Weitere fügst du später in den Einstellungen hinzu.",
		machineReady: "Bereit",
		machineUnavailable: "Nicht erreichbar",
		addMachine: "Rechner hinzufügen",
		radiusMachines: "Bei Radius anmelden für deine Radius-Rechner",
		aboutRadius: "Über Radius",
		aboutRadiusText: "Erreiche dieses Pi von überall, melde dich mit deinem Konto an und teile Arbeitsbereiche.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
