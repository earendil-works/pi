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
			"Deine Anmeldungen sind mit diesem Schlüssel verschlüsselt, der nie in einer Sicherung liegt. Bewahre ihn sicher auf: Wer dieses Pi wiederherstellt, braucht ihn, um die Anmeldungen zurückzubekommen.",
		recoveryKeyCopy: "Kopieren",
		recoveryKeyCopied: "Kopiert",
		secrets: "Zugangsdaten",
		inventory: "Gespeicherte Zugangsdaten",
		plugin: "Plugin",
		provider: "Anbieter",
		modelProviders: "Modellanbieter",
		mcpServers: "MCP-Server",
		radius: "Radius",
		noSecrets: "Noch keine Zugangsdaten gespeichert",
		noSecretsDetail: "Zugangsdaten erscheinen hier, sobald ein Plugin sie speichert.",
		inventoryLoading: "Gespeicherte Zugangsdaten werden geladen …",
		inventoryFailed: "Die gespeicherten Zugangsdaten konnten nicht aufgelistet werden.",
		currentVault: "Aktueller Tresor",
		fileVault: "Dateitresor",
		macKeychainVault: "macOS-Schlüsselbund",
		macKeychainPrompt:
			"Wenn macOS nach Zugriff auf den Schlüsselbund fragt, antworte auf dem Mac, auf dem dieses Pi läuft.",
		macKeychainUnavailable:
			"Dieser Server kann den macOS-Schlüsselbund mit dem Schlüssel dieses Tresors nicht lesen.",
		macKeychainBackup:
			"Pi sichert diesen Schlüssel nicht und zeigt ihn nicht als Wiederherstellungsschlüssel an. Bewahre den Schlüsselbundeintrag auf, um deine Zugangsdaten wiederherzustellen.",
		restoreNeedsFileVault:
			"Schließe einen laufenden Tresorwechsel ab und wechsle auf diesem Pi zum Dateitresor, bevor du eine Sicherung wiederherstellst.",
		vaultUnavailable: "Der aktuelle Tresor ist nicht verfügbar.",
		vaultLoading: "Tresoreinstellungen werden geladen …",
		vaultChanged:
			"Der Tresor wurde in einem anderen Fenster geändert. Prüfe den aktuellen Tresor und versuche es erneut.",
		vaultChoices: "Alternative Tresore",
		vaultPluginHelp:
			"Erstelle ein kompatibles Tresor-Plugin und lade P4 neu. Sein Tresor erscheint automatisch hier.",
		vaultRotationNotice:
			"Pi erstellt beim Tresorwechsel einen neuen Schlüssel und verschlüsselt alle gespeicherten Zugangsdaten neu. Wähle den aktuellen Tresortyp, um den Schlüssel zu erneuern. Bewahre den ursprünglichen Schlüssel für bestehende Sicherungen auf.",
		migrate: "Tresor wechseln",
		rotate: "Schlüssel erneuern",
		resumeMigration: "Wechsel fortsetzen",
		cancelMigration: "Wechsel abbrechen",
		migrationPreparing: "Der Tresorwechsel wartet auf das Umschalten. Setze ihn hier fort oder brich ihn ab.",
		migrationTransferring:
			"Der neue Tresor ist aktiv. Setze den Wechsel fort, um die übrigen Zugangsdaten neu zu verschlüsseln.",
		migrationWorking: "Schlüsselspeicher wird aktualisiert …",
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
