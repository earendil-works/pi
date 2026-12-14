// The notes plugin's texts people see (decision 65): its ticks' labels, the add dialog's heading, the notebook view's
// and Settings part's texts, and the refusals a person can cause. Imported by the kind, the store and every facet that
// renders.

import { formatTime } from "@earendil-works/p4/v1";
import { notesPlugin } from "./plugin.ts";

/** How `written` shows a note's time: one options object, so Chord keeps one formatter for it per reader's language. */
const WRITTEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** The notes plugin's texts, by key. */
export const messages = notesPlugin.messages({
	en: {
		plugin: "Notes",
		kindTitle: "Notebook",
		view: "Notes",
		tickRead: "Read",
		tickWrite: "Write",
		newest: "Newest first",
		oldest: "Oldest first",
		order: "Order",
		empty: "No notes yet.",
		more: "More notes",
		newNote: "A new note",
		add: "Add",
		edit: "Edit",
		remove: "Delete",
		save: "Save",
		cancel: "Cancel",
		byPi: "Pi",
		/** An agent author where the reader may not learn its session's name (the hidden-names rule). */
		anAgent: "an agent",
		noNote: "This note is not here any more.",
		orderChanged: "The notebook's order changed; read it again from the start.",
		/** Who wrote a note and when, the time in the reader's language. */
		written: (author: string, at: number) => `${author} · ${formatTime(at, WRITTEN)}`,
	},
});
