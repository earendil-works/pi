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
			"Choisir un autre dossier ou une autre machine démarre une nouvelle sauvegarde, et chaque session y est envoyée en entier.",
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
		pausedNoTarget: "En pause jusqu’à ce que vous choisissiez l’emplacement des sauvegardes",
		since: (at: number) => `Depuis le ${formatTime(at, WHEN)}`,
		more: "Charger plus de sessions",
		aSession: "Une session",
		noSession: "Cette session n’existe plus.",
		targetSuperseded: "Un choix plus récent de l’emplacement des sauvegardes a été enregistré.",
		policyWaitsForTarget: "La sauvegarde reste désactivée tant que sa cible n’est pas valide.",
		policyNameOrganization:
			"Ajoutez l’organisation à la cible Radius. Dans un fichier, elle doit préciser vers quel compte sauvegarder.",
		policyMachineByKey: 'Désignez la machine du dossier par sa clé : { "thing": "<kind>:<key>" }.',
		policyTargetFailed: "Impossible d’ouvrir la cible de sauvegarde.",
		folder: "Un dossier",
		radius: "Votre compte Radius",
		useRadius: "Sauvegarder dans votre compte Radius",
		radiusSetup: "Connectez-vous dans Global → Connexion Radius pour sauvegarder ici.",
		radiusOwner: "Un propriétaire doit se connecter dans Global → Connexion Radius pour sauvegarder ici.",
		restoreWhy: "Restaurer un Pi à partir de sa sauvegarde",
		restoreFolder: "Un dossier",
		restoreOnMachine:
			"Choisissez le dossier de sauvegarde sur l’une des machines de ce Pi. Si sa machine n’est pas dans la liste, ajoutez-la d’abord.",
		restoreOnlyThisDevice:
			"Seul cet appareil est connecté. Si la sauvegarde se trouve sur un autre ordinateur, ajoutez-le d’abord avec « Ajouter une machine ».",
		restoreMachineReady: "Prête",
		restoreMachineUnavailable: "Indisponible",
		restoreAddMachine: "Ajouter une machine",
		restoreWhose: "Quel Pi voulez-vous restaurer ?",
		restoreNone: "Le dossier ou le compte choisi ne contient aucune sauvegarde de Pi.",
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
			"Facultatif. Saisissez la clé de récupération de l’ancien Pi pour conserver ses identifiants. Sans elle, vous vous reconnectez à chaque service.",
		restoreKeyShow: "Afficher",
		restoreKeyHide: "Masquer",
		restoreKeyWrong:
			"Cette clé de récupération n’ouvre pas les identifiants de cette sauvegarde. Vérifiez-la, ou laissez le champ vide pour restaurer sans eux. Rien n’a changé.",
		restoreBack: "Retour",
		restoreDone: "Restauration de votre Pi… Cette page se recharge dès qu’il est prêt.",
		radiusSignedOut: "Ce Pi n’est pas connecté à Radius. Connectez-vous dans Global → Connexion Radius.",
		radiusOtherOrganization:
			"Ce Pi est connecté à une autre organisation Radius que celle qui contient ses sauvegardes. Connectez-vous à cette organisation dans Global → Connexion Radius.",
		noTargetType: (type: string) => `Ce Pi n’a pas de cible de sauvegarde de type ${type}.`,
		badTargetSettings: (reason: string) => `Ces paramètres ne conviennent pas à la cible de sauvegarde : ${reason}`,
		machineUnavailable: "La machine de ce dossier est injoignable. Vérifiez qu’elle est en ligne.",
		folderMissing: (path: string) =>
			`Le dossier ${path} est introuvable. Vérifiez que son disque ou son partage réseau est connecté.`,
		notAFolder: (path: string) => `${path} n’est pas un dossier.`,
		noAccess: (path: string) => `Pi n’est pas autorisé à écrire dans ${path}. Choisissez un autre dossier.`,
		notAbsolute: (path: string) =>
			`${path} n’est pas un chemin complet. Saisissez-en un qui commence par / (ou par un lecteur, comme C:\\, sous Windows).`,
		insidePiData: "Choisissez un dossier en dehors du dossier de données de Pi.",
		noTarget: "Choisissez d’abord l’emplacement des sauvegardes.",
		notNewPi: "Ce Pi a déjà des sessions. Une sauvegarde ne peut être restaurée que dans un Pi neuf.",
		noBackupThere: (device: string) => `Il n’y a aucune sauvegarde de ${device} ici.`,
		restoring: "Une restauration est déjà en cours.",
		uploadFailed: "L’envoi a échoué.",
		stoppedDiverged:
			"Un autre Pi a modifié cette session en premier, si bien que sa sauvegarde ne correspond plus à cette session.",
		stoppedBehind: "La sauvegarde contient des modifications que cette session n’a plus.",
		stoppedRefused: "La cible de sauvegarde a refusé un envoi.",
		invalidTarget: "La cible de sauvegarde est inutilisable tant que vous ne la modifiez pas.",
		catchUpFailed: "Cette session n’a pas pu être sauvegardée pendant 7 jours. Ouvrez-la pour réessayer.",
		restoreCancelled: "La restauration a été annulée. Rien n’a changé.",
		restoreFailed: "La restauration a échoué. Rien n’a changé. Réessayez.",
		restoreStaged: "La restauration est terminée. Pi redémarre…",
		restoreReloaded:
			"La restauration s’est arrêtée, car le plugin de sauvegarde a été rechargé. Rien n’a changé. Réessayez.",
		restoreStuck:
			"La restauration a échoué en cours de route et n’a pas pu être annulée. Pi n’accepte aucune modification jusqu’à son redémarrage, et il pourrait redémarrer en tant que Pi restauré.",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "Restauration de votre Pi…"
				: `Restauration de votre Pi… ${formatNumber(done)} ${done <= 1 ? "session" : "sessions"} sur ${formatNumber(total)}`,
		restoreElsewhere: "Les modifications faites ailleurs pendant la restauration ne sont pas conservées.",
		restoreCancel: "Annuler",
		notSupervised:
			"Pi s’exécute au premier plan (pi-roam server), donc rien ne le redémarrerait après la restauration. Démarrez-le avec pi-roam start, puis lancez la restauration.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
