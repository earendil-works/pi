// German catalog for pi.secrets.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/secrets";

export const catalog = {
	namespace: "pi.secrets",
	locale: "de",
	messages: {
		itemMissing: "Die gespeicherten Zugangsdaten sind nicht mehr verfügbar.",
		itemUnreadable: "Die gespeicherten Zugangsdaten können nicht mehr gelesen werden.",
		keyMissing: "Die gespeicherten Zugangsdaten können nicht mehr entschlüsselt werden.",
		accessDenied: "Du hast keinen Zugriff auf diese gespeicherten Zugangsdaten.",
		vaultFailed: "Auf die gespeicherten Zugangsdaten konnte nicht zugegriffen werden. Versuche es erneut.",
		recoveryKeyWrong: "Dieser Schlüssel öffnet die Anmeldungen dieser Sicherung nicht.",
		noRecoveryKey:
			"Die Anmeldungen dieses Pi liegen in einem Tresor mit eigenem Schlüssel, daher gibt es keinen Wiederherstellungsschlüssel zum Anzeigen.",
		recoveryKey: "Wiederherstellungsschlüssel",
		recoveryKeyShow: "Anzeigen",
		recoveryKeyWhy:
			"Deine Anmeldungen sind mit diesem Schlüssel verschlüsselt, der nie in einer Sicherung liegt. Bewahre ihn sicher auf: Beim Wiederherstellen dieses Pi brauchst du ihn, um deine Anmeldungen zurückzubekommen.",
		recoveryKeyCopy: "Kopieren",
		recoveryKeyCopied: "Kopiert",
		vault: "Tresor",
		inventory: "Gespeicherte Zugangsdaten",
		thing: "Ding",
		kind: "Art",
		account: "Konto",
		settings: "Einstellungen",
		openThingSettings: (name: string) => `Einstellungen von ${name} öffnen`,
		noSecrets: "Noch keine Zugangsdaten gespeichert",
		noSecretsDetail: "Zugangsdaten erscheinen hier, sobald ein Plugin sie speichert.",
		inventoryLoading: "Gespeicherte Zugangsdaten werden geladen…",
		inventoryFailed: "Die gespeicherten Zugangsdaten konnten nicht aufgelistet werden.",
		currentVault: "Aktueller Tresor",
		fileVault: "Dateitresor",
		macKeychainVault: "macOS-Schlüsselbund",
		macKeychainPrompt: "Wenn macOS nach Zugriff fragt, antworte auf dem Mac, auf dem Pi läuft.",
		macKeychainUnavailable:
			"Dieser Server kann den macOS-Schlüsselbund mit dem Schlüssel dieses Tresors nicht lesen.",
		restoreNeedsFileVault:
			"Schließe einen laufenden Tresorwechsel ab und wechsle auf diesem Pi zum Dateitresor, bevor du eine Sicherung wiederherstellst.",
		vaultUnavailable: "Der aktuelle Tresor ist nicht verfügbar.",
		vaultLoading: "Tresoreinstellungen werden geladen…",
		vaultChanged:
			"Der Tresor wurde in einem anderen Fenster geändert. Prüfe den aktuellen Tresor und versuche es erneut.",
		vaultPluginHelp: "Erstelle ein kompatibles Tresor-Plugin und lade dieses Pi neu. Der Tresor erscheint dann hier.",
		vaultChangeNotice: (destination: string) =>
			`Pi erstellt einen neuen Schlüssel in ${destination} und verschlüsselt alle gespeicherten Zugangsdaten neu. Bewahre den alten Schlüssel für bestehende Sicherungen auf.`,
		keychainChangeNotice: (destination: string) =>
			`Pi erstellt einen neuen Schlüssel in ${destination} und verschlüsselt alle gespeicherten Zugangsdaten neu. Bewahre den alten Schlüssel für bestehende Sicherungen und den Schlüsselbundeintrag für künftige Wiederherstellungen auf.`,
		migrateQuestion: "Tresor wechseln?",
		rotateQuestion: "Schlüssel erneuern?",
		migrate: "Tresor wechseln",
		rotate: "Schlüssel erneuern",
		resumeMigration: "Wechsel fortsetzen",
		cancelMigration: "Wechsel abbrechen",
		migrationPreparing: "Ein Tresorwechsel wurde nicht abgeschlossen. Setze ihn fort oder brich ihn ab.",
		migrationTransferring:
			"Ein Tresorwechsel wurde nach dem Umschalten zum neuen Tresor unterbrochen. Setze ihn fort, um die übrigen Zugangsdaten neu zu verschlüsseln.",
		migrationWorking: "Schlüsselspeicher wird aktualisiert…",
		migrationFailed:
			"Der Tresorwechsel konnte nicht abgeschlossen werden. Prüfe den aktuellen Tresor und versuche es erneut.",
		migrationComplete: "Tresorwechsel abgeschlossen",
		keyRotated: "Schlüssel erneuert",
		newVaultKey: (vault: string) => `${vault} enthält jetzt den neuen Verschlüsselungsschlüssel.`,
		saveNewKey: "Neuen Wiederherstellungsschlüssel speichern",
		newKeyWarning:
			"Wer diesen Schlüssel und deine Sicherung hat, kann deine gespeicherten Zugangsdaten entschlüsseln. Bewahre ihn separat auf, bevor du dieses Fenster schließt.",
		revealNewKey: "Schlüssel anzeigen",
		oldBackupKey: "Ältere Sicherungen benötigen weiterhin ihren ursprünglichen Wiederherstellungsschlüssel.",
		done: "Fertig",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
