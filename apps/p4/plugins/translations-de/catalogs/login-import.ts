// German catalog for pi.login-import.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/login-import";

export const catalog = {
	namespace: "pi.login-import",
	locale: "de",
	messages: {
		plugin: "Anmeldungen importieren",
		title: "Vorhandene API-Schlüssel nutzen",
		why: "Findet API-Schlüssel, die deine anderen Tools auf diesem Rechner schon nutzen, in deiner Shell oder im Terminal-pi. Dort funktionieren sie weiter. Abos werden nicht importiert.",
		look: "Nach Schlüsseln suchen",
		looking: "Suche läuft…",
		nothing: "Keine Anmeldungen gefunden.",
		apiKey: "API-Schlüssel",
		fromVariable: (variable: string) => `Aus ${variable}`,
		follows: "Folgt der Variable",
		copy: "Eine Kopie",
		serverCopy: "Eine Kopie: nicht in deiner Shell",
		inServer: (variable: string) => `${variable} in Pis Umgebung`,
		fromPi: "auth.json des Terminal-pi",
		alsoIn: (places: string) => `Auch in ${places}`,
		keyEnding: (last4: string) => `…${last4}`,
		import: "Ausgewählte importieren",
		imported: (count: number) => `${count} ${count === 1 ? "Anmeldung" : "Anmeldungen"} importiert.`,
		gone: "Diese wurden schon verwendet. Suche erneut.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
