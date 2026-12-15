// The secrets plugin's translated, non-sensitive texts.

import { secretsPlugin } from "./plugin.ts";

/** Person-facing Secrets texts: errors by stable error meaning, then the recovery key's. */
export const messages = secretsPlugin.messages({
	en: {
		itemMissing: "The saved value is no longer available.",
		itemUnreadable: "The saved value can no longer be read.",
		keyMissing: "The saved value can no longer be unlocked.",
		accessDenied: "You do not have access to this saved value.",
		vaultFailed: "The saved value could not be accessed. Try again.",
		recoveryKeyWrong: "That key doesn't open this backup's logins.",
		noRecoveryKey: "This Pi's logins are kept in a vault with its own key: there is no recovery key to show.",
		recoveryKey: "Recovery key",
		recoveryKeyShow: "Show",
		recoveryKeyWhy:
			"Your logins are encrypted with this key, which is never in a backup. Keep it somewhere safe: restoring this Pi needs it to bring your logins back.",
		recoveryKeyCopy: "Copy",
		recoveryKeyCopied: "Copied",
		secrets: "Secrets",
		inventory: "Saved secrets",
		plugin: "Plugin",
		provider: "Provider",
		modelProviders: "Model providers",
		mcpServers: "MCP servers",
		radius: "Radius",
		noSecrets: "No saved secrets yet",
		noSecretsDetail: "Credentials appear here when a plugin saves them.",
		inventoryLoading: "Loading saved secrets…",
		inventoryFailed: "Saved secrets could not be listed.",
		currentVault: "Current vault",
		fileVault: "File vault",
		macKeychainVault: "macOS Keychain",
		macKeychainPrompt: "If macOS asks for Keychain access, respond on the Mac that runs this Pi.",
		macKeychainUnavailable: "This server cannot read the macOS Keychain that holds this vault’s key.",
		macKeychainBackup:
			"Pi does not include this key in backups or show it as a recovery key. Keep the Keychain item to restore saved secrets.",
		restoreNeedsFileVault: "Finish any vault change and switch this Pi to File vault before restoring a backup.",
		vaultUnavailable: "The current vault is unavailable.",
		vaultLoading: "Loading vault settings…",
		vaultChanged: "The vault changed in another window. Review the current vault and try again.",
		vaultChoices: "Alternate vaults",
		vaultPluginHelp: "Create a compatible vault plugin and reload P4. Its vault will appear here automatically.",
		vaultRotationNotice:
			"Pi creates a new key and re-encrypts all saved secrets when you migrate. Choose your current vault type to rotate the key. Keep the original key for existing backups.",
		migrate: "Migrate vault",
		rotate: "Rotate key",
		resumeMigration: "Resume migration",
		cancelMigration: "Cancel migration",
		migrationPreparing: "A vault change is waiting to switch. Resume it or cancel it here.",
		migrationTransferring:
			"A vault change switched to the new vault before finishing. Resume it to re-encrypt the remaining secrets.",
		migrationWorking: "Updating key storage…",
		migrationFailed: "The vault change could not be completed. Review the current vault and try again.",
		migrationComplete: "Migration complete",
		keyRotated: "Key rotated",
		newVaultKey: (vault: string) => `${vault} now holds the new encryption key.`,
		saveNewKey: "Save your new recovery key",
		newKeyWarning:
			"Anyone with this key and your backup can decrypt your saved secrets. Save it separately before closing this window.",
		revealNewKey: "Reveal key",
		oldBackupKey: "Backups made before this change still need their original recovery key.",
		done: "Done",
	},
});
