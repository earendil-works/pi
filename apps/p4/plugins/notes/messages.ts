// The notes plugin's texts people see (decision 65): its ticks' labels, as Who may shows them, the add dialog's
// heading, the notebook view's and Settings part's texts, and the refusals a person can cause. Imported by the kind,
// the store and every facet that renders.

import { defineMessages, formatTime } from "@earendil-works/p4/v1";

/** How `written` shows a note's time: one options object, so Chord keeps one formatter for it per reader's language. */
const WRITTEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** The notes plugin's texts, by key. */
export const messages = defineMessages("notes", {
	en: {
		plugin: "Notes",
		kindTitle: "Notebook",
		view: "Notes",
		tickRead: "Read",
		tickWrite: "Write",
		newest: "Newest first",
		oldest: "Oldest first",
		order: "Order",
		loading: "Loading…",
		empty: "No notes yet.",
		writeOnly: "You may add notes here, but not read them.",
		more: "More notes",
		newNote: "A new note",
		add: "Add",
		edit: "Edit",
		remove: "Delete",
		save: "Save",
		cancel: "Cancel",
		byPi: "Pi",
		noNote: "This note is not here any more.",
		orderChanged: "The notebook's order changed; read it again from the start.",
		/** Who wrote a note and when, the time in the reader's language. */
		written: (author: string, at: number) => `${author} · ${formatTime(at, WRITTEN)}`,
	},
});
