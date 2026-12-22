// German catalog for pi.environments.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/environments";

export const catalog = {
	namespace: "pi.environments",
	locale: "de",
	messages: {
		tickRead: "Ansehen",
		tickUse: "Verwenden",
		tickWork: "Hier arbeiten",
		machines: "Rechner",
		thisDevice: "Dieses Gerät",
		notHere: "Dieser Rechner ist hier nicht verfügbar.",
		noUse: "Du darfst diesen Rechner hier nicht verwenden.",
		noWork: "Agenten dürfen hier nicht auf diesem Rechner arbeiten.",
		folderUnreachable: "Der Rechner ist gerade nicht erreichbar, daher kann der Ordner nicht geprüft werden.",
		folderMissing: (path: string) => `Auf diesem Rechner gibt es keinen Ordner ${path}.`,
		notAFolder: (path: string) => `${path} ist eine Datei, kein Ordner.`,
		folderUnreadable: (path: string, why: string) => `Der Ordner ${path} kann nicht gelesen werden: ${why}`,
		scratchUnmade: (path: string, why: string) => `Der Scratch-Ordner ${path} konnte nicht angelegt werden: ${why}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
