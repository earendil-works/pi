// German catalog for pi.auth.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/auth";

export const catalog = {
	namespace: "pi.auth",
	locale: "de",
	messages: {
		method: "Anmeldemethode",
		openProvider: (provider: string) => `${provider} zur Anmeldung öffnen`,
		deviceCode: "Dein Code",
		copy: "Kopieren",
		copied: "Kopiert",
		submit: "Weiter",
		show: "Anzeigen",
		hide: "Ausblenden",
		working: "Anmeldung läuft…",
		done: "Angemeldet",
		tryAgain: "Erneut versuchen",
		cancel: "Abbrechen",
		noSignIn: "Für diesen Anbieter gibt es hier keine Anmeldung.",
		failed: "Die Anmeldung ist fehlgeschlagen.",
		failedWith: (why: string) => why,
		expired: "Die Anmeldung hat zu lange gedauert.",
		stopped: "Die Anmeldung wurde unterbrochen. Starte sie erneut.",
		noAttempt: "Diese Anmeldung gehört dir nicht, wurde bereits verwendet oder ist abgelaufen. Melde dich erneut an.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
