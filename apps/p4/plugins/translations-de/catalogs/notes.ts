// German catalog for pi.notes.

import { formatTime, type MessagesOf, type Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/notes";

const WRITTEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const catalog = {
	namespace: "pi.notes",
	locale: "de",
	messages: {
		plugin: "Notizen",
		kindTitle: "Notizbuch",
		view: "Notizen",
		tickRead: "Lesen",
		tickWrite: "Schreiben",
		newest: "Neueste zuerst",
		oldest: "Älteste zuerst",
		order: "Reihenfolge",
		loading: "Wird geladen…",
		empty: "Noch keine Notizen.",
		more: "Weitere Notizen",
		newNote: "Eine neue Notiz",
		add: "Hinzufügen",
		edit: "Bearbeiten",
		remove: "Löschen",
		save: "Speichern",
		cancel: "Abbrechen",
		byPi: "Pi",
		noNote: "Diese Notiz ist nicht mehr vorhanden.",
		orderChanged: "Die Reihenfolge im Notizbuch hat sich geändert; lies es erneut von Anfang an.",
		written: (author: string, at: number) => `${author} · ${formatTime(at, WRITTEN)}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
