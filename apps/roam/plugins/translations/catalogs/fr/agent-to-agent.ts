// French catalog for pi.agent-to-agent.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/agent-to-agent";

export const catalog = {
	namespace: "pi.agent-to-agent",
	locale: "fr",
	messages: {
		kindTitle: "D’agent à agent",
		tickRead: "Voir quels outils d’agent à agent sont activés",
		tickUse: "Écrire aux agents des autres sessions, lire leurs réponses et arrêter leur travail",
		tickEdit: "Activer et désactiver les outils d’agent à agent",
		toolsNote:
			"L’agent d’une session peut écrire aux agents des autres sessions de son réseau d’agents, lire leurs réponses et arrêter leur travail. Le réseau d’agents regroupe les sessions situées sous l’emplacement à partir duquel ce paramètre s’applique. Chaque session choisit quelles sessions peuvent lui écrire.",
		hiddenLine:
			"Désactivé ici : les agents d’ici et en dessous ne peuvent écrire à aucune autre session, et aucune session ne peut leur écrire.",
		toolSend: "Écrire aux autres sessions",
		toolSendLine: "Chaque message permet à la session de répondre une fois.",
		toolAnswer: "Lire les réponses des autres sessions",
		toolStop: "Arrêter le travail des autres sessions",
		toolList: "Lister les sessions auxquelles écrire",
		inbox: "Messages des autres sessions",
		inboxOpen: "De n’importe quelle session de son réseau d’agents",
		inboxReplies: "Uniquement les réponses à ses propres messages",
		inboxDefault: "Valeur par défaut",
		inboxDefaultPrivate: "Valeur par défaut pour une session privée",
		shareSession: (place: string) =>
			`Les personnes présentes peuvent utiliser l’agent de cette session pour écrire aux autres sessions du réseau d’agents de ${place}, lire leurs réponses et arrêter leur travail.`,
		sharePlace: (place: string) =>
			`Les personnes présentes peuvent utiliser les agents des sessions d’ici pour écrire aux autres sessions du réseau d’agents de ${place}, lire leurs réponses et arrêter leur travail.`,
		cardSent: "Message envoyé à une autre session",
		cardSending: "Envoi d’un message à une autre session",
		cardAnswers: "Réponses d’une autre session lues",
		cardReadingAnswers: "Lecture des réponses d’une autre session",
		cardStopped: "Autre session arrêtée",
		cardStopping: "Arrêt d’une autre session",
		cardListed: "Sessions joignables listées",
		cardListing: "Recherche des sessions joignables",
		cardInboxRead: "Réception des messages d’une session consultée",
		cardInboxReading: "Consultation de la réception des messages d’une session",
		cardInboxSet: "Réception des messages d’une session réglée",
		cardInboxSetting: "Réglage de la réception des messages d’une session",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
