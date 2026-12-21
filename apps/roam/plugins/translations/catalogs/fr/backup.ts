// French catalog for pi.backup.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/backup";

/** How a time shows (a state's start, a backup's last one): one options object, so one formatter per language. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How the time of day shows, today and yesterday. */
const CLOCK: Intl.DateTimeFormatOptions = { timeStyle: "short" };

export const catalog = {
	namespace: "pi.backup",
	locale: "fr",
	messages: {
		kindTitle: "Sauvegarde",
		tickManage: "Gérer",
		enabled: "Sauvegarder ce Pi",
		enabledSoon: "Bientôt disponible : les sauvegardes ne peuvent pas encore être activées.",
		where: "Emplacement des sauvegardes",
		saveRecoveryKey:
			"Conservez votre clé de récupération en lieu sûr ; vous en aurez besoin pour restaurer vos identifiants.",
		newPlace:
			"Un autre dossier ou une autre machine constitue une nouvelle sauvegarde : chaque session y est envoyée en entier.",
		chooseTarget: "Choisir",
		otherTarget: (type: string) => `Une cible de type ${type}`,
		clear: "Effacer",
		notYet: "Pas encore sauvegardé",
		sessions: "Sessions",
		sessionsSynced: "Sauvegardées",
		sessionsRetrying: "Nouvelle tentative",
		sessionsPaused: "En pause",
		sessionsStopped: "Arrêtées",
		stateCount: (count: number) => formatNumber(count),
		sessionSynced: "Sauvegardée",
		sessionStoppedWhy: (error: string) => `Arrêtée : ${error}`,
		piSynced: "Sauvegardé",
		piStoppedWhy: (error: string) => `Arrêté : ${error}`,
		uploading: "Envoi en cours",
		retryingWhy: (error: string) => `Nouvelle tentative : ${error}`,
		pausedOff: "En pause : la sauvegarde est désactivée",
		pausedNoTarget: "En pause : aucun emplacement choisi",
		since: (at: number) => `Depuis le ${formatTime(at, WHEN)}`,
		more: "Charger plus de sessions",
		aSession: "Une session",
		noSession: "Cette session n’existe plus.",
		targetSuperseded: "Un choix plus récent de l’emplacement des sauvegardes a été enregistré.",
		policyWaitsForTarget: "En attente d’une cible valide.",
		policyNameOrganization:
			"Indiquez l’organisation : une cible Radius dans un fichier doit préciser à qui appartient le compte.",
		policyMachineByKey: 'Désignez la machine du dossier par sa clé : { "thing": "<kind>:<key>" }.',
		policyTargetFailed: "La cible ne s’est pas ouverte.",
		folder: "Un dossier",
		radius: "Votre compte Radius",
		useRadius: "Sauvegarder dans votre compte Radius",
		radiusSetup: "Connectez-vous dans Global → Connexion Radius pour sauvegarder ici.",
		radiusOwner: "Un propriétaire doit se connecter dans Global → Connexion Radius pour sauvegarder ici.",
		restoreWhy: "Restaurer un Pi à partir de sa sauvegarde",
		restoreFolder: "Un dossier",
		restoreOnMachine:
			"Un dossier de sauvegarde se trouve sur l’une des machines de ce Pi. S’il se trouve sur une machine que vous avez ignorée, ajoutez d’abord cette machine.",
		restoreOnlyThisDevice:
			"Seul cet appareil est connecté. Si la sauvegarde se trouve sur un autre ordinateur, ajoutez-le d’abord avec « Ajouter une machine ».",
		restoreMachineReady: "Prête",
		restoreMachineUnavailable: "Indisponible",
		restoreAddMachine: "Ajouter une machine",
		restoreWhose: "La sauvegarde de quel Pi ?",
		restoreNone: "Il n’y a aucune sauvegarde de Pi à cet endroit.",
		restoreDetails: (at: number | null, days: number, sessions: number) =>
			`${
				at === null
					? "Dernière sauvegarde inconnue"
					: days <= 0
						? `Dernière sauvegarde aujourd’hui à ${formatTime(at, CLOCK)}`
						: days === 1
							? `Dernière sauvegarde hier à ${formatTime(at, CLOCK)}`
							: `Dernière sauvegarde le ${formatTime(at, WHEN)}`
			} · ${sessions <= 1 ? `${formatNumber(sessions)} session` : `${formatNumber(sessions)} sessions`}`,
		restoreUnnamed: "Un Pi",
		restoreKey: "Clé de récupération",
		restoreKeyNote:
			"Facultatif : la clé de récupération de l’ancien Pi conserve ses identifiants. Sans elle, vous vous reconnectez à chaque compte.",
		restoreKeyShow: "Afficher",
		restoreKeyHide: "Masquer",
		restoreKeyWrong:
			"Cette clé n’ouvre pas les identifiants de cette sauvegarde. Rien n’a changé : ce Pi est toujours neuf.",
		restoreBack: "Retour",
		restoreDone: "Restauration de votre Pi… Cette page se recharge dès qu’il est prêt.",
		radiusSignedOut: "Ce Pi n’est pas connecté à Radius pour le moment.",
		radiusOtherOrganization:
			"Ce Pi est connecté à une autre organisation Radius que celle qui contient ses sauvegardes.",
		noTargetType: (type: string) => `Il n’y a pas de cible de sauvegarde de type ${type} ici.`,
		badTargetSettings: (reason: string) => `Ces paramètres ne conviennent pas à la cible de sauvegarde : ${reason}`,
		machineUnavailable: "La machine de ce dossier est injoignable pour le moment.",
		folderMissing: (path: string) =>
			`Le dossier ${path} est introuvable pour le moment (un disque ou un partage non connecté ?).`,
		notAFolder: (path: string) => `${path} n’est pas un dossier.`,
		noAccess: (path: string) => `Pi n’est pas autorisé à écrire dans ${path}.`,
		notAbsolute: (path: string) =>
			`${path} n’est pas un chemin complet : commencez à la racine du système de fichiers de la machine.`,
		insidePiData: "Une sauvegarde ne peut pas se trouver dans le dossier de données de Pi.",
		noTarget: "Choisissez d’abord l’emplacement des sauvegardes.",
		notNewPi: "Ce Pi n’est pas neuf : une restauration remplacerait son contenu.",
		noBackupThere: (device: string) => `Il n’y a aucune sauvegarde de ${device} ici.`,
		restoring: "Une restauration est déjà en cours.",
		uploadFailed: "L’envoi a échoué.",
		stoppedDiverged:
			"Un autre Pi a poursuivi cette session en premier : l’historique de la sauvegarde n’est pas celui de cette session.",
		stoppedBehind: "Cette session a perdu des modifications que sa sauvegarde contient déjà.",
		stoppedRefused: "La cible de sauvegarde a refusé un envoi.",
		invalidTarget: "La cible de sauvegarde est inutilisable tant que vous ne la modifiez pas.",
		catchUpFailed:
			"Cette session n’a pas pu être sauvegardée pendant 7 jours. L’ouvrir déclenche une nouvelle tentative.",
		restoreCancelled: "La restauration a été annulée. Rien n’a changé : ce Pi est toujours neuf.",
		restoreFailed: "La restauration a échoué. Rien n’a changé : ce Pi est toujours neuf.",
		restoreStaged: "La restauration est terminée : Pi redémarre avec les données restaurées.",
		restoreReloaded:
			"La restauration s’est arrêtée : le plugin de sauvegarde a été rechargé. Rien n’a changé : ce Pi est toujours neuf.",
		restoreStuck:
			"La restauration a échoué après le marquage du Pi restauré, et la marque n’a pas pu être retirée. Pi n’accepte plus aucune modification pour le moment, et son prochain démarrage pourrait en faire le Pi restauré.",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "Restauration de votre Pi…"
				: `Restauration de votre Pi… ${formatNumber(done)} ${done <= 1 ? "session" : "sessions"} sur ${formatNumber(total)}`,
		restoreElsewhere: "Les modifications faites ailleurs pendant la restauration ne sont pas conservées.",
		restoreCancel: "Annuler",
		notSupervised:
			"Rien ne redémarrerait ce Pi après la restauration : il s’exécute au premier plan (pi-roam server). Démarrez-le avec pi-roam start, puis lancez la restauration.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
