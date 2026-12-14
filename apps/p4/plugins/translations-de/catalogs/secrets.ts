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
		recoveryKeyWrong: "Das ist nicht der Wiederherstellungsschlüssel dieses Pi. Prüfe ihn und versuche es erneut.",
		noRecoveryKey:
			"Die Anmeldungen dieses Pi liegen in einem Tresor mit eigenem Schlüssel: Es gibt keinen Wiederherstellungsschlüssel anzuzeigen.",
		notAsked: "Keine Wiederherstellung wartet auf einen Wiederherstellungsschlüssel.",
		recoveryKey: "Wiederherstellungsschlüssel",
		recoveryKeyShow: "Anzeigen",
		recoveryKeyWhy:
			"Deine Anmeldungen sind mit diesem Schlüssel verschlüsselt, der nie in einer Sicherung liegt. Bewahre ihn sicher auf: Wer dieses Pi auf einem anderen Rechner wiederherstellt, braucht ihn, um die Anmeldungen zurückzubekommen.",
		recoveryKeyCopy: "Kopieren",
		recoveryKeyCopied: "Kopiert",
		restoreKeyTitle: "Hol deine Anmeldungen zurück",
		restoreKeyWhy: "Füge deinen Wiederherstellungsschlüssel ein, um die Anmeldungen dieses Pi zu behalten.",
		restoreKeyPartly:
			"Dieser Schlüssel hat einige Anmeldungen zurückgebracht. Die übrigen liegen im zuvor genutzten Tresor: Füge auch dessen Wiederherstellungsschlüssel ein.",
		restoreKeyField: "Wiederherstellungsschlüssel",
		restoreKeyUse: "Anmeldungen wiederherstellen",
		restoreKeyWithout: "Ich habe ihn nicht",
		withoutKeyTitle: "Ohne Wiederherstellungsschlüssel weitermachen?",
		withoutKeyText: "Die alten Anmeldungen dieses Pi werden verworfen: Du meldest dich bei jeder erneut an.",
		withoutKeyPartlyText:
			"Die Anmeldungen im zuvor genutzten Tresor bleiben gesperrt: Du meldest dich bei jeder erneut an.",
		withoutKeyAct: "Alte Anmeldungen verwerfen",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
