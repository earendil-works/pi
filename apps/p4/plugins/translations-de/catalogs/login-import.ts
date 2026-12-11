// German catalog for pi.login-import.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/login-import";

export const catalog = {
	namespace: "pi.login-import",
	locale: "de",
	messages: {
		plugin: "Anmeldungen importieren",
		title: "Bestehende Anmeldungen importieren",
		why: "Importiere die API-Schlüssel, die dein bestehendes Pi verwendet: aus der Umgebung deiner Shell, wo die Anmeldung der Variable folgt, oder als Kopie aus auth.json.",
		look: "Nach Anmeldungen suchen",
		looking: "Suche läuft…",
		nothing: "Keine Anmeldungen gefunden.",
		apiKey: "API-Schlüssel",
		fromVariable: (variable: string) => `Aus ${variable}`,
		follows: "Folgt der Variable: Eine Änderung in der Umgebung deiner Shell aktualisiert die Anmeldung.",
		copy: "Eine Kopie: Eine spätere Änderung an auth.json ändert die Anmeldung nicht.",
		fromPi: "Pis auth.json",
		alsoIn: (places: string) => `Auch in ${places}`,
		keyEnding: (last4: string) => `…${last4}`,
		import: "Ausgewählte importieren",
		imported: (count: number) => `${count} ${count === 1 ? "Anmeldung" : "Anmeldungen"} importiert.`,
		gone: "Die gefundenen Anmeldungen wurden verwendet: Suche erneut.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
