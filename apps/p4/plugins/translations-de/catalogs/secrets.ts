// German catalog for pi.secrets.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/secrets";

export const catalog = {
	namespace: "pi.secrets",
	locale: "de",
	messages: {
		itemMissing: "Der gespeicherte Wert ist nicht mehr verfügbar.",
		itemUnreadable: "Der gespeicherte Wert kann nicht mehr gelesen werden.",
		keyMissing: "Der gespeicherte Wert kann nicht mehr entschlüsselt werden.",
		accessDenied: "Du hast keinen Zugriff auf diesen gespeicherten Wert.",
		vaultFailed: "Auf den gespeicherten Wert konnte nicht zugegriffen werden. Versuche es erneut.",
		notOnWindows:
			"Gespeicherte Werte sind unter Windows noch nicht verfügbar: p4 on Windows is in progress (ERNDL-1059).",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
