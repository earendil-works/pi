// German catalog for pi.environments.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/environments";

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
		machinesLine: "Die Rechner, auf denen die Sitzungen hier arbeiten dürfen.",
		folderUnreachable: "Der Rechner ist gerade nicht erreichbar, daher kann der Ordner nicht geprüft werden.",
		folderMissing: (path: string) => `Auf diesem Rechner gibt es keinen Ordner ${path}.`,
		notAFolder: (path: string) => `${path} ist eine Datei, kein Ordner.`,
		folderUnreadable: (path: string, why: string) => `Der Ordner ${path} kann nicht gelesen werden: ${why}`,
		scratchUnmade: (path: string, why: string) => `Der Scratch-Ordner ${path} kann nicht angelegt werden: ${why}`,
		profilesUnreachable:
			"Der Rechner ist gerade nicht erreichbar, daher können seine Shells nicht aufgelistet werden.",
		noProfiles: "Dieser Rechner kann seine Shells nicht auflisten: sein pi-env ist zu alt, oder er hat keines.",
		profilesHeading: "Shell für Befehle",
		profilesNote: "Worin die Befehle der Agenten auf diesem Rechner laufen, in jeder Sitzung.",
		terminalShellHeading: "Shell für Terminals",
		terminalShellNote: "Was ein neues Terminal auf diesem Rechner öffnet, auch die Terminals der Agenten.",
		profilesRefresh: "Erneut suchen",
		profileDefault: "Standard des Rechners",
		profileDefaultIs: (name: string) => `Standard des Rechners (${name})`,
		profileMissing: "Auf dem Rechner gerade nicht gefunden",
		noSuchShell: "Dieser Rechner hat diese Shell gerade nicht. Erneut suchen, dann eine der gelisteten wählen.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
