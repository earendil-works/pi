// German catalog for pi.login-import.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/login-import";

export const catalog = {
	namespace: "pi.login-import",
	locale: "de",
	messages: {
		plugin: "Anmeldungen importieren",
		title: "Bestehende Anmeldungen verwenden",
		why: "Importiere die API-Schlüssel und Abonnements deines bestehenden Pi, ob aus den Umgebungsvariablen deiner Shell oder aus auth.json.",
		look: "Nach Anmeldungen suchen",
		looking: "Suche läuft…",
		nothing: "Keine Anmeldungen gefunden.",
		apiKey: "API-Schlüssel",
		subscription: "Abonnement",
		subscriptionWarning:
			"Beim Import wird dieses Abonnement hierher verschoben: Dein bestehendes Pi wird bei der nächsten Aktualisierung eines der beiden abgemeldet. Melde dich stattdessen hier separat an, um beide zu behalten.",
		fromPi: "Pis auth.json",
		alsoIn: (places: string) => `Auch in ${places}`,
		keyEnding: (last4: string) => `…${last4}`,
		import: "Ausgewählte importieren",
		imported: (count: number) => `${count} ${count === 1 ? "Anmeldung" : "Anmeldungen"} importiert.`,
		gone: "Die gefundenen Anmeldungen wurden verwendet: Suche erneut.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
