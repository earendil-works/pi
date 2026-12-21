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
		help: "Les noms d’hôte auxquels ce Pi répond en plus de localhost : celui pour lequel un proxy inverse ou un tunnel lui transmet les requêtes.",
		hosts: "Noms d’hôte",
		none: "Aucun pour l’instant.",
		add: "Ajouter",
		current: "Cette page",
		change: (host: string) => `Modifier ${host}`,
		remove: (host: string) => `Retirer ${host}`,
		removeTitle: (host: string) => `Retirer ${host} ?`,
		removeText: "Les requêtes qui lui sont adressées seront ensuite refusées.",
		removeHere:
			"Cette page l’utilise : elle cesse de fonctionner dès qu’il est retiré. Ouvrez le Pi sur localhost ou un autre nom d’hôte pour continuer.",
		removeAct: "Retirer",
		editTitle: "Modifier le nom d’hôte",
		editText: "Les requêtes adressées à l’ancien nom seront ensuite refusées.",
		editHere:
			"Cette page l’utilise : elle cesse de fonctionner dès qu’il change. Ouvrez le Pi avec le nouveau nom pour continuer.",
		hostName: "Nom d’hôte",
		save: "Enregistrer",
		cancel: "Annuler",
		others: (hosts: string) => `D’autres plugins autorisent : ${hosts}.`,
		onlyLocal: "Les requêtes adressées à d’autres noms d’hôte sont refusées ; localhost fonctionne toujours.",
		notHost:
			"Ce n’est pas un nom d’hôte : des lettres, des chiffres, des points et des tirets, et un port après un deux-points (example.com:8443).",
		already: "Déjà dans la liste.",
		signInElsewhere: "Se connecter depuis un autre appareil",
		offerHost:
			"Les autres appareils joignent ce Pi par un nom d’hôte pour lequel un proxy inverse ou un tunnel lui transmet les requêtes, une fois ce nom ajouté ici.",
		offerOpen: "Ajouter un nom d’hôte",
		tooMany: "32 noms d’hôte au maximum.",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
