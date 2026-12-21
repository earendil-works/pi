// French catalog for pi.environments.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/environments";

export const catalog = {
	namespace: "pi.environments",
	locale: "fr",
	messages: {
		tickRead: "Voir",
		tickUse: "Utiliser",
		tickWork: "Travailler ici",
		machines: "Machines",
		thisDevice: "Cet appareil",
		notHere: "Cette machine n’est pas disponible ici.",
		noUse: "Vous ne pouvez pas utiliser cette machine ici.",
		noWork: "Les agents ne peuvent pas travailler sur cette machine ici.",
		folderUnreachable: "La machine est injoignable pour le moment, le dossier ne peut donc pas être vérifié.",
		folderMissing: (path: string) => `Il n’y a pas de dossier ${path} sur cette machine.`,
		notAFolder: (path: string) => `${path} est un fichier, pas un dossier.`,
		folderUnreadable: (path: string, why: string) => `Impossible de lire le dossier ${path} : ${why}`,
		scratchUnmade: (path: string, why: string) => `Impossible de créer le dossier temporaire ${path} : ${why}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
