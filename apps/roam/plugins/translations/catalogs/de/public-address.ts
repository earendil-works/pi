// German catalog for pi.public-address.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/public-address";

export const catalog = {
	namespace: "pi.public-address",
	locale: "de",
	messages: {
		kindTitle: "Öffentliche Adresse",
		tickRead: "Lesen",
		tickEdit: "Bearbeiten",
		help: "Die Hostnamen, unter denen dieses Pi außer localhost antwortet, etwa der Name, den ein Reverse Proxy oder Tunnel an dieses Pi weiterleitet.",
		hosts: "Hostnamen",
		none: "Noch keine.",
		add: "Hinzufügen",
		current: "Diese Seite",
		change: (host: string) => `${host} ändern`,
		remove: (host: string) => `${host} entfernen`,
		removeTitle: (host: string) => `${host} entfernen?`,
		removeText: "Dieses Pi lehnt danach Anfragen für diesen Hostnamen ab.",
		removeHere:
			"Diese Seite nutzt diesen Hostnamen und funktioniert nicht mehr, sobald er entfernt ist. Um weiterzuarbeiten, öffne dieses Pi über localhost oder einen anderen Hostnamen.",
		removeAct: "Entfernen",
		editTitle: "Hostnamen ändern",
		editText: "Dieses Pi lehnt danach Anfragen für den alten Namen ab.",
		editHere:
			"Diese Seite nutzt diesen Hostnamen und funktioniert nicht mehr, sobald er sich ändert. Um weiterzuarbeiten, öffne dieses Pi unter dem neuen Namen.",
		hostName: "Hostname",
		save: "Speichern",
		cancel: "Abbrechen",
		others: (hosts: string) => `Andere Plugins erlauben: ${hosts}.`,
		onlyLocal: "Anfragen an andere Hostnamen werden abgelehnt; localhost funktioniert immer.",
		notHost:
			"Gib einen Hostnamen aus Buchstaben, Ziffern, Punkten und Bindestrichen ein, optional mit einem Port nach einem Doppelpunkt (example.com:8443).",
		already: "Dieser Hostname ist schon in der Liste.",
		signInElsewhere: "Andere Geräte",
		offerHost:
			"Damit andere Geräte dieses Pi erreichen, füge den Hostnamen hinzu, den ein Reverse Proxy oder Tunnel an dieses Pi weiterleitet.",
		offerOpen: "Hostnamen hinzufügen",
		tooMany: "Du kannst höchstens 32 Hostnamen hinzufügen. Entferne zuerst einen.",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
