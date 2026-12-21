// French catalog for pi.secrets.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/secrets";

export const catalog = {
	namespace: "pi.secrets",
	locale: "fr",
	messages: {
		itemMissing: "La valeur enregistrée n’est plus disponible.",
		itemUnreadable: "La valeur enregistrée ne peut plus être lue.",
		keyMissing: "La valeur enregistrée ne peut plus être déverrouillée.",
		accessDenied: "Vous n’avez pas accès à cette valeur enregistrée.",
		vaultFailed: "Impossible d’accéder à la valeur enregistrée. Réessayez.",
		recoveryKeyWrong: "Cette clé n’ouvre pas les identifiants de cette sauvegarde.",
		noRecoveryKey:
			"Les identifiants de ce Pi sont conservés dans un coffre doté de sa propre clé : il n’y a aucune clé de récupération à afficher.",
		recoveryKey: "Clé de récupération",
		recoveryKeyShow: "Afficher",
		recoveryKeyWhy:
			"Vos identifiants sont chiffrés avec cette clé, qui ne figure jamais dans une sauvegarde. Conservez-la en lieu sûr : la restauration de ce Pi en a besoin pour récupérer vos identifiants.",
		recoveryKeyCopy: "Copier",
		recoveryKeyCopied: "Copié",
		vault: "Coffre",
		inventory: "Secrets enregistrés",
		thing: "Élément",
		kind: "Type",
		account: "Compte",
		settings: "Paramètres",
		openThingSettings: (name: string) => `Ouvrir les paramètres de ${name}`,
		noSecrets: "Aucun secret enregistré pour l’instant",
		noSecretsDetail: "Les identifiants apparaissent ici dès qu’un plugin les enregistre.",
		inventoryLoading: "Chargement des secrets enregistrés…",
		inventoryFailed: "Impossible de lister les secrets enregistrés.",
		currentVault: "Coffre actuel",
		fileVault: "Coffre fichier",
		macKeychainVault: "Trousseau macOS",
		macKeychainPrompt: "Si macOS demande l’accès, répondez sur le Mac où Pi s’exécute.",
		macKeychainUnavailable: "Ce serveur ne peut pas lire le trousseau macOS qui contient la clé de ce coffre.",
		restoreNeedsFileVault:
			"Terminez tout changement de coffre et faites passer ce Pi au coffre fichier avant de restaurer une sauvegarde.",
		vaultUnavailable: "Le coffre actuel est indisponible.",
		vaultLoading: "Chargement des paramètres du coffre…",
		vaultChanged: "Le coffre a changé dans une autre fenêtre. Vérifiez le coffre actuel et réessayez.",
		vaultPluginHelp: "Créez un plugin de coffre compatible et rechargez ce Pi pour le voir ici.",
		vaultChangeNotice: (destination: string) =>
			`Pi va créer une nouvelle clé dans ${destination} et chiffrer à nouveau tous les secrets enregistrés. Conservez l’ancienne clé pour les sauvegardes existantes.`,
		keychainChangeNotice: (destination: string) =>
			`Pi va créer une nouvelle clé dans ${destination} et chiffrer à nouveau tous les secrets enregistrés. Conservez l’ancienne clé pour les sauvegardes existantes et l’élément du trousseau pour les restaurations futures.`,
		migrateQuestion: "Migrer le coffre ?",
		rotateQuestion: "Renouveler la clé ?",
		migrate: "Migrer le coffre",
		rotate: "Renouveler la clé",
		resumeMigration: "Reprendre la migration",
		cancelMigration: "Annuler la migration",
		migrationPreparing: "Un changement de coffre attend la bascule. Reprenez-le ou annulez-le ici.",
		migrationTransferring:
			"Un changement de coffre est passé au nouveau coffre avant d’être terminé. Reprenez-le pour chiffrer à nouveau les secrets restants.",
		migrationWorking: "Mise à jour du stockage des clés…",
		migrationFailed: "Le changement de coffre n’a pas pu être terminé. Vérifiez le coffre actuel et réessayez.",
		migrationComplete: "Migration terminée",
		keyRotated: "Clé renouvelée",
		newVaultKey: (vault: string) => `${vault} contient désormais la nouvelle clé de chiffrement.`,
		saveNewKey: "Enregistrez votre nouvelle clé de récupération",
		newKeyWarning:
			"Quiconque possède cette clé et votre sauvegarde peut déchiffrer vos secrets enregistrés. Enregistrez-la à part avant de fermer cette fenêtre.",
		revealNewKey: "Afficher la clé",
		oldBackupKey:
			"Les sauvegardes faites avant ce changement nécessitent toujours leur clé de récupération d’origine.",
		done: "Terminé",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
