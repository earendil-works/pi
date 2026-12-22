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
		unsaved:
			"Ce navigateur n’a pas pu enregistrer ces commentaires, ils seront donc perdus à la fermeture de la page.",
		comment: "Commenter",
		commentLabel: "Votre commentaire",
		add: "Ajouter",
		cancel: "Annuler",
		comments: (count: number) =>
			count <= 1 ? `${formatNumber(count)} commentaire à envoyer` : `${formatNumber(count)} commentaires à envoyer`,
		deleted: "Ce texte a été supprimé du document.",
		send: "Envoyer",
		clear: "Tout effacer",
		remove: "Retirer",
		tooLarge: "Le document dépasserait 2 Mio. Raccourcissez-le et réessayez.",
		noSession: "Ce document n’est dans aucune session, il n’y a donc aucun agent à qui envoyer des commentaires.",
		mayNotSend: "Vous ne pouvez pas envoyer de messages à l’agent de cette session.",
		tooLong: "Ces commentaires sont trop longs pour être envoyés en une fois. Envoyez-en moins à la fois.",
		cannotAdd:
			"Les commentaires à envoyer ont changé entre-temps, ce commentaire ne peut donc pas être ajouté. Envoyez-les ou effacez-les d’abord.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
