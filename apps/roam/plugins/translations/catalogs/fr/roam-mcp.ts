// French catalog for pi.roam-mcp.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/roam-mcp";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const catalog = {
	namespace: "pi.roam-mcp",
	locale: "fr",
	messages: {
		connectedApps: "Apps connectées",
		intro: (days: number) =>
			`Connectez un client MCP à un espace de travail pour qu’il agisse en votre nom. Il n’aura jamais plus de droits que vous. Les jetons expirent après ${formatNumber(days)} jours sans utilisation.`,
		yourApps: "Vos apps",
		noApps: "Vous n’avez connecté aucune app.",
		connectApp: "Connecter une app…",
		thisPi: "Ce Pi",
		allowGuests: "Autoriser les invités à connecter des apps",
		guestPolicy:
			"Si cette option est désactivée, seuls les propriétaires peuvent connecter des apps. Les apps déjà connectées par les invités restent suspendues jusqu’à la réactivation de l’option.",
		paused:
			"Un propriétaire a désactivé l’accès des invités. Vos apps sont suspendues, mais vous pouvez toujours révoquer leur accès.",
		appLimit: (limit: number) =>
			`Révoquez l’accès d’une app avant d’en connecter une autre. Vous pouvez avoir jusqu’à ${formatNumber(limit)} apps connectées.`,
		connectTitle: "Connecter une app",
		appName: "Nom de l’app",
		workspace: "Espace de travail",
		chooseWorkspace: "Choisir un espace de travail…",
		searchWorkspaces: "Rechercher des espaces de travail",
		noWorkspaces: "Aucun espace de travail disponible.",
		noMatches: "Aucun résultat.",
		role: "Rôle maximal",
		viewer: "Lecteur",
		participant: "Participant",
		editor: "Éditeur",
		admin: "Administrateur",
		readOnly: "Lecture seule",
		readOnlyHint: "Bloquer les modifications même si le rôle les autorise.",
		descendants: "Inclure les espaces de travail en dessous de celui-ci",
		limit: "N’accordez à cette app que les droits dont elle a besoin. Son jeton ne s’affichera qu’une fois.",
		connect: "Connecter",
		setup: (name: string) => `Configurer ${name}`,
		direct:
			"Connectez-vous directement à ce Pi via localhost ou une connexion HTTPS de confiance. Les relais ne sont pas pris en charge.",
		instructions:
			"Dans votre client MCP, choisissez « Streamable HTTP » et utilisez cette URL du serveur. Dans l’en-tête Authorization, saisissez Bearer suivi d’un espace et du jeton.",
		serverUrl: "URL du serveur",
		copyUrl: "Copier l’URL du serveur",
		token: "Jeton de l’app",
		copyToken: "Copier le jeton",
		copied: "Copié",
		copyFailed: "Impossible de copier le texte. Sélectionnez-le et copiez-le manuellement.",
		once: "Avant de fermer, enregistrez le jeton dans le coffre de l’app. Vous ne pourrez plus l’afficher. Ne l’insérez jamais dans une URL ni dans une conversation.",
		done: "Terminé",
		below: (place: string) => `${place} et en dessous`,
		roleLimit: (role: string) => `Rôle maximal : ${role}`,
		readLimit: (role: string) => `Rôle maximal : ${role} · Lecture seule`,
		neverUsed: "Jamais utilisée",
		lastUsed: (at: number) => `Dernière utilisation le ${formatTime(at, WHEN)}`,
		revokeApp: (name: string) => `Révoquer l’accès de ${name}`,
		revokeTitle: (name: string) => `Révoquer l’accès de « ${name} » ?`,
		revokeHint: "Ce jeton ne fonctionnera plus. L’activité passée restera visible ici.",
		revoke: "Révoquer",
		revoked: (name: string) => `Accès de ${name} révoqué`,
		activity: "Activité récente",
		noActivity: "Aucune activité des apps pour l’instant.",
		started: (at: number) => `Démarré · ${formatTime(at, WHEN)}`,
		completed: (at: number) => `Terminé · ${formatTime(at, WHEN)}`,
		failed: (at: number) => `Échec · ${formatTime(at, WHEN)}`,
		loadMore: "Charger plus",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
