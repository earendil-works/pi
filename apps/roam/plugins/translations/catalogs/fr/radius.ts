// French catalog for pi.radius.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/radius";

const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const catalog = {
	namespace: "pi.radius",
	locale: "fr",
	messages: {
		plugin: "Radius",
		connectionTitle: "Connexion",
		radiusMachine: "Machine Radius",
		tickManage: "Gérer",
		tickEdit: "Modifier",
		signedOutHint:
			"Connectez ce Pi à Radius pour utiliser les modèles, outils et machines de Radius et l’accès à distance. Radius facture l’utilisation à votre organisation.",
		signIn: "Se connecter à Radius",
		signingIn: "Connexion à Radius…",
		signedInAs: "Connecté en tant que",
		lastSignedInAs: "Dernière connexion en tant que",
		sessionEnded: "Reconnectez-vous à Radius : votre connexion a pris fin.",
		otherAccount: "Le compte Radius a changé. Reconnectez-vous.",
		apiKey: "Connectez-vous avec votre navigateur ou un code ; une clé d’API ne peut pas être utilisée ici.",
		signInEnded: "Cette connexion a déjà été utilisée ou a expiré. Reconnectez-vous.",
		otherGateway: "Radius a changé pour ce Pi. Reconnectez-vous.",
		signOut: "Se déconnecter de Radius",
		signOutTitle: "Déconnecter ce Pi de Radius ?",
		signOutHint:
			"Les modèles, outils et machines de Radius et l’accès à distance s’arrêtent jusqu’à ce que vous vous reconnectiez. Les fournisseurs de modèles qui ont leur propre connexion continuent de fonctionner.",
		signOutConfirm: "Se déconnecter",
		turnOnRemote: "Activer l’accès à distance",
		remoteDeviceOpen: "Sur l’autre appareil, ouvrez ce Pi dans Radius et connectez-vous à Radius depuis celui-ci.",
		remoteAddressLabel: "Ce Pi dans Radius",
		remoteAddressQr: "Ce Pi dans Radius sous forme de QR code",
		profileLabel: "Radius",
		profileLinked: "Associé",
		profileAccount: "Paramètres du compte",
		openSettings: "Ouvrir Global → Connexion Radius",
		cancel: "Annuler",
		userIn: (user: string, organization: string) => `${user} (${organization})`,
		details: "Détails",
		copied: "Copié",
		copy: "Copier",
		copyCommand: "Copier la commande",
		ownerOnly: "Seul un propriétaire de ce Pi peut le connecter à Radius.",
		ownerOnlyMachines:
			"Seul un propriétaire de ce Pi peut ajouter des machines dans Radius ou choisir lesquelles apparaissent dans Pi.",
		notSignedIn: "Ce Pi n’est pas connecté à Radius. Un propriétaire le connecte dans Global → Connexion Radius.",
		accountFailed:
			"Votre compte Radius n’a pas autorisé ce Pi. Reconnectez-vous à Radius dans Global → Connexion Radius.",
		unreachable: "Radius est injoignable depuis cette machine. Vérifiez le réseau.",
		radiusFailed: "Radius n’a pas pu effectuer cette opération pour le moment. Les détails indiquent sa réponse.",
		machines: "Vos machines dans Radius",
		syncSwitch: "Afficher mes machines Radius dans Pi",
		syncHint:
			"Chaque machine apparaît d’elle-même dans Pi et disparaît quand elle quitte Radius. Une machine que vous supprimez dans Pi n’y revient pas tant que vous ne l’ajoutez pas de nouveau ici.",
		modelsAndTools: "Modèles et outils",
		modelsSwitch: "Ajouter les modèles Radius à Pi",
		modelsHint: "Ajoute un fournisseur de modèles qui utilise la connexion Radius de ce Pi.",
		ownerOnlyModels: "Seul un propriétaire de ce Pi peut activer ou désactiver les modèles Radius.",
		modelsTitle: "Modèles",
		modelsSignedIn: "Connecté via Global → Connexion Radius",
		modelsSignedOut: "Connexion requise dans Global → Connexion Radius",
		modelsSignIn:
			"Les modèles Radius utilisent la connexion de ce Pi : connectez-vous dans Global → Connexion Radius.",
		modelsOff: "Les modèles de Radius sont désactivés pour ce Pi.",
		accountPolicyApplying:
			"La stratégie de l’appareil du compte Radius de ce Pi est en cours d’application. Réessayez dans un instant.",
		modelsUnlisted: "Impossible de lister les modèles de Radius pour le moment.",
		toolsSwitch: "Ajouter les outils Radius à Pi",
		toolsHint:
			"Ajoute un serveur MCP nommé radius pour que les agents puissent utiliser les outils Radius avec cette connexion.",
		integrationHint:
			"Désactiver une de ces options supprime le fournisseur ou le serveur correspondant. Supprimer celui-ci désactive aussi son option.",
		ownerOnlyTools: "Seul un propriétaire de ce Pi peut choisir si les outils Radius sont dans Pi.",
		mcpSource: "le compte Radius de ce Pi",
		mcpSignedOut: "Ce Pi n’est pas connecté à Radius. Un propriétaire le connecte dans Global → Connexion Radius.",
		noMachines: "Aucune machine dans Radius pour l’instant.",
		listing: "Récupération de vos machines auprès de Radius…",
		online: "En ligne",
		offline: "Hors ligne",
		unknown: "Inconnu",
		lastSeen: (at: string) => `Vue pour la dernière fois le ${formatTime(at, MOMENT)}`,
		inPi: "Dans Pi",
		deletedByHand: "Supprimée dans Pi",
		notInPi: "Pas encore dans Pi",
		addBack: "L’ajouter de nouveau",
		addToPi: "Ajouter à Pi",
		addMachine: "Ajouter une machine",
		addHint:
			"Exécutez l’une de ces commandes sur la machine à ajouter. Elle installe l’agent Radius (pi-env), qui connecte la machine à Radius. La machine apparaît ensuite ici parmi vos machines, et d’elle-même dans Pi tant que l’option est activée.",
		asking: "Demande d’un code à Radius…",
		expires: (at: string) => `Le code ne fonctionne qu’une fois, jusqu’au ${formatTime(at, MOMENT)}.`,
		shell: "macOS et Linux",
		powershell: "Windows (PowerShell, expérimental)",
		newCode: "Nouveau code",
		machine: "Machine",
		machineId: "ID Radius",
		copyMachineId: "Copier l’ID Radius",
		removeNamed: (name: string) => `Retirer « ${name} » de Radius ?`,
		atRadius: "Dans Radius",
		gone: "N’apparaît plus dans Radius",
		ready: "Prête",
		unavailable: "Indisponible",
		remove: "Retirer de Radius",
		removeTitle: "Retirer cette machine de Radius ?",
		removeHint:
			"Radius oublie la machine et déconnecte son agent. Aucun Pi ne peut l’atteindre tant qu’elle n’est pas ajoutée de nouveau. Si la synchronisation des machines est activée, Pi la retire aussi ici.",
		removeConfirm: "Retirer",
		removed: "Retirée de Radius.",
		notListed: "Cette machine ne fait plus partie de vos machines dans Radius.",
		isThisDevice: "Cette machine est cet appareil. Elle figure dans Pi sous le nom « Cet appareil ».",
		thisDevice: "Cet appareil",
		deviceSwitch: "Ajouter cet appareil à Radius",
		deviceHint:
			"Installe l’agent Radius (pi-env) sur cet appareil, pour qu’il fasse partie de vos machines dans Radius et que vos autres Pi puissent l’atteindre. Désactiver cette option le retire de Radius.",
		deviceSignedOut: "Connectez ce Pi à Radius dans Global → Connexion Radius pour ajouter cet appareil à Radius.",
		deviceStopped: "Arrêté",
		deviceByHand: "Installé manuellement",
		deviceManagedBy: (manager: string) => `Géré par ${manager}`,
		deviceManagedByCommand: "Géré par la commande pi-roam",
		deviceManage: (app: string) => `Faire exécuter l’agent par ${app}`,
		deviceLoginItemOff: (app: string) =>
			`L’élément en arrière-plan de ${app} est désactivé : cet appareil est donc injoignable. Activez-le dans Réglages Système › Général › Ouverture et extensions.`,
		deviceLoginItemsOpen: "Ouvrir Ouverture et extensions",
		deviceManageHint:
			"L’agent s’exécute alors en tant que l’app qui a lancé ce Pi : le système demande l’accès au nom de l’app, et ce que vous avez autorisé pour l’app vaut aussi pour l’agent. Sa connexion à Radius reste telle quelle.",
		deviceVersion: (version: string) => `pi-env ${version}`,
		deviceOther: (gateway: string) =>
			`L’agent Radius de cet appareil est connecté à un autre compte Radius ou à un autre Radius (${gateway}). Remplacez-le pour utiliser le compte de ce Pi.`,
		deviceOtherNamed: (name: string, gateway: string) =>
			`L’agent Radius de cet appareil est connecté sous le nom « ${name} » à un autre compte Radius ou à un autre Radius (${gateway}). Remplacez-le pour utiliser le compte de ce Pi.`,
		deviceReplace: "Le remplacer par le compte de ce Pi",
		deviceReplaceTitle: "Remplacer l’agent Radius de cet appareil ?",
		deviceReplaceHint:
			"Pi retire l’agent connecté à l’autre compte (de Radius aussi, quand c’est possible) et ajoute cet appareil avec le compte de ce Pi. Les sessions que d’autres Pi ont sur cet appareil s’arrêtent.",
		deviceReplaceConfirm: "Remplacer",
		deviceRemoveTitle: "Retirer cet appareil de Radius ?",
		deviceRemoveHint:
			"Son agent Radius a été installé manuellement. Pi retire cet appareil de Radius et désinstalle l’agent. Les sessions que d’autres Pi ont sur cet appareil s’arrêtent.",
		deviceRemoveConfirm: "Retirer",
		deviceRevoked:
			"Cet appareil a été retiré dans Radius. Son agent, installé manuellement, reste tel quel. Activez cette option pour ajouter de nouveau l’appareil, ou désinstallez l’agent.",
		deviceRevokedBy: (manager: string) =>
			`Cet appareil a été retiré dans Radius. Son agent est géré par ${manager}, qui le retirera à sa prochaine exécution. Activez cette option pour ajouter de nouveau l’appareil.`,
		deviceRevokedByCommand:
			"Cet appareil a été retiré dans Radius. Son agent est géré par la commande pi-roam, dont le Pi le retirera à sa prochaine exécution. Activez cette option pour ajouter de nouveau l’appareil.",
		deviceUninstall: "Désinstaller l’agent de cet appareil",
		deviceFailed:
			"Impossible d’utiliser l’agent Radius (pi-env) de cet appareil. Les détails indiquent ce qui s’est mal passé.",
		deviceChanged: "L’agent Radius de cet appareil a changé entre-temps. Vérifiez-le de nouveau, puis réessayez.",
		ownerOnlyDevice: "Seul un propriétaire de ce Pi peut ajouter cet appareil à Radius ou l’en retirer.",
		signedInAgain: "Ce Pi s’est reconnecté à Radius entre-temps. Réessayez.",
		notAgent: "Seul l’agent d’une session qui travaille sur cette machine peut s’y connecter.",
		staleTarget: "Cette connexion à la machine n’est plus valide. Demandez de nouveau la machine.",
		machineOffline:
			"La machine n’est pas connectée à Radius. Elle est éteinte ou en veille, ou son agent pi-env ne s’exécute pas. Démarrez-la, puis réessayez.",
		machineRemoved: "La machine a été retirée de Radius. Inscrivez-la de nouveau, ou supprimez-la dans Pi.",
		connectFailed:
			"Impossible de se connecter à la machine via Radius. Les détails indiquent ce qui s’est mal passé.",
		remote: "Accès à distance",
		remoteSwitch: "Accès à distance",
		remoteHint:
			"Ouvrez ce Pi via Radius depuis n’importe quel navigateur. Les personnes avec qui vous le partagez peuvent aussi se connecter.",
		statusLabel: "État",
		remoteOff: "Désactivé",
		remoteConnecting: "Connexion…",
		remoteOnline: "En ligne",
		remoteOffline: "Hors ligne, nouvelle tentative",
		remoteOpen: "Ouvrir dans Radius",
		ownerOnlyRemote: "Seul un propriétaire de ce Pi peut activer ou désactiver l’accès à distance.",
		remoteName: "Nom",
		remoteNameHint: "Le nom de ce Pi dans Radius. Laissez vide pour utiliser le nom de cet appareil.",
		remoteNameSave: "Enregistrer",
		remoteNameLimit: (limit: number) => `Le nom ne doit pas dépasser ${formatNumber(limit)} caractères.`,
		ownerOnlyName: "Seul un propriétaire de ce Pi peut modifier son nom dans Radius.",
		remoteFailed: "Radius a refusé ce Pi. Les détails indiquent sa réponse.",
		remoteNotEnabled:
			"Radius n’a pas encore activé l’accès à distance pour ce compte. Demandez à votre administrateur Radius. Ce Pi continue d’essayer entre-temps.",
		remoteTaken: "Une autre copie de ce Pi est en ligne dans Radius. Ce Pi se connecte dès qu’elle se déconnecte.",
		remoteRateLimited: "Ce Pi a tenté de joindre Radius trop souvent. Il réessaie dans une minute.",
		remoteLost: "Ce Pi a perdu sa connexion à Radius. Il réessaie.",
		remoteSignIn: "Radius",
		forwardsSignedOut:
			"Ce Pi n’est pas connecté à Radius et ne peut donc pas rediriger de ports. Un propriétaire le connecte dans Global → Connexion Radius.",
		forwardsRemoteOff:
			"L’accès à distance est désactivé, les ports de cet appareil ne peuvent donc pas être redirigés. Un propriétaire l’active dans Global → Connexion Radius.",
		noForward: "Cette redirection de port n’existe plus.",
		tooManyForwards: (count: number) =>
			`Cet appareil a déjà ${formatNumber(count)} redirections de port. Fermez-en une d’abord.`,
		ownPort: (port: number) => `Le port ${port} appartient à ce Pi. Il n’est jamais redirigé.`,
		forwardsFailed:
			"Impossible d’atteindre les redirections de port de la machine. Les détails indiquent ce qui s’est mal passé.",
		machineNoForwards:
			"L’agent Radius (pi-env) de cette machine est trop ancien pour rediriger des ports. Mettez-le à jour sur la machine.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
