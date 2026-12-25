// French catalog for pi.markdown-documents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/markdown-documents";

export const catalog = {
	namespace: "pi.markdown-documents",
	locale: "fr",
	messages: {
		kindTitle: "Document",
		tickRead: "Lire",
		tickWrite: "Écrire",
		view: "Document",
		edit: "Modifier",
		done: "Terminé",
		source: "Markdown",
		empty: "Ce document est vide.",
		unsaved: "Ces commentaires ne peuvent pas être conservés sur cet appareil.",
		comment: "Commenter",
		commentLabel: "Votre commentaire",
		add: "Ajouter",
		cancel: "Annuler",
		comments: (count: number) =>
			count <= 1 ? `${formatNumber(count)} commentaire à envoyer` : `${formatNumber(count)} commentaires à envoyer`,
		deleted: "Le texte commenté a été supprimé.",
		send: "Envoyer",
		clear: "Tout effacer",
		remove: "Retirer",
		tooLarge: "Le document dépasserait 2 Mio.",
		noSession: "Les commentaires vont à l’agent de la session où se trouve un document : celui-ci n’est dans aucune.",
		mayNotSend: "Vous ne pouvez pas envoyer de messages à l’agent de cette session.",
		tooLong: "Ces commentaires sont trop longs pour être envoyés en une fois : envoyez-en moins.",
		cannotAdd:
			"Ce commentaire ne peut pas être ajouté maintenant : les commentaires à envoyer ont changé. Envoyez-les ou effacez-les d’abord.",
		toolsTitle: "Outils de documents",
		toolsNote: "Les agents écrivent des documents avec vous : plans, rapports, notes.",
		toolsHidden: "Désactivé ici : les agents d’ici et en dessous n’ont aucun outil de documents.",
		toolRead: "Lire des documents",
		toolWrite: "Réécrire des documents",
		toolWriteLine: "Remplace tout le texte en une fois.",
		toolEdit: "Modifier des documents",
		toolEditLine: "Change des parties du texte.",
		toolMake: "Créer des documents",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
