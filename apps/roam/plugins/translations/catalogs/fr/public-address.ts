// French catalog for pi.public-address.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/public-address";

export const catalog = {
	namespace: "pi.public-address",
	locale: "fr",
	messages: {
		kindTitle: "Adresse publique",
		tickRead: "Lire",
		tickEdit: "Modifier",
		help: "Les noms d’hôte auxquels ce Pi répond en plus de localhost, comme celui pour lequel un proxy inverse ou un tunnel lui transmet les requêtes.",
		hosts: "Noms d’hôte",
		none: "Aucun pour l’instant.",
		add: "Ajouter",
		current: "Cette page",
		change: (host: string) => `Modifier ${host}`,
		remove: (host: string) => `Retirer ${host}`,
		removeTitle: (host: string) => `Retirer ${host} ?`,
		removeText: "Ce Pi refusera ensuite les requêtes adressées à ce nom d’hôte.",
		removeHere:
			"Cette page utilise ce nom d’hôte et cessera de fonctionner dès qu’il sera retiré. Pour continuer à travailler, ouvrez ce Pi sur localhost ou avec un autre nom d’hôte.",
		removeAct: "Retirer",
		editTitle: "Modifier le nom d’hôte",
		editText: "Ce Pi refusera ensuite les requêtes adressées à l’ancien nom.",
		editHere:
			"Cette page utilise ce nom d’hôte et cessera de fonctionner dès qu’il changera. Pour continuer à travailler, ouvrez ce Pi avec le nouveau nom.",
		hostName: "Nom d’hôte",
		save: "Enregistrer",
		cancel: "Annuler",
		others: (hosts: string) => `D’autres plugins autorisent : ${hosts}.`,
		onlyLocal: "Les requêtes adressées à d’autres noms d’hôte sont refusées ; localhost fonctionne toujours.",
		notHost:
			"Saisissez un nom d’hôte composé de lettres, de chiffres, de points et de tirets, avec éventuellement un port après un deux-points (example.com:8443).",
		already: "Ce nom d’hôte est déjà dans la liste.",
		signInElsewhere: "Autres appareils",
		offerHost:
			"Pour joindre ce Pi depuis d’autres appareils, ajoutez le nom d’hôte pour lequel un proxy inverse ou un tunnel lui transmet les requêtes.",
		offerOpen: "Ajouter un nom d’hôte",
		tooMany: "Vous pouvez ajouter au plus 32 noms d’hôte. Retirez-en d’abord un.",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
