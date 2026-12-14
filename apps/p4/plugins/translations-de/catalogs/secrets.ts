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
		recoveryKeyWrong: "Dieser Schlüssel öffnet die Anmeldungen dieser Sicherung nicht.",
		noRecoveryKey:
			"Die Anmeldungen dieses Pi liegen in einem Tresor mit eigenem Schlüssel: Es gibt keinen Wiederherstellungsschlüssel anzuzeigen.",
		recoveryKey: "Wiederherstellungsschlüssel",
		recoveryKeyShow: "Anzeigen",
		recoveryKeyWhy:
			"Deine Anmeldungen sind mit diesem Schlüssel verschlüsselt, der nie in einer Sicherung liegt. Bewahre ihn sicher auf: Wer dieses Pi auf einem anderen Rechner wiederherstellt, braucht ihn, um die Anmeldungen zurückzubekommen.",
		recoveryKeyCopy: "Kopieren",
		recoveryKeyCopied: "Kopiert",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
