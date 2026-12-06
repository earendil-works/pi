// The notes kind (`p4.notes.notes`, target §3, §24): notebooks. Anyone, people and agents, may make
// one; it may be linked in any number of workspaces, its notes, keyed by the thing's id, the same in each. Read sees
// the notes and their order; Write includes Read and adds, edits and removes notes and sets the order. A new link
// starts with both for everyone there and the agents (so withholding Write leaves a reader); a share's guests read. A
// make may hand over the first note. Data only: every facet imports it, and `/v1` promises it (`NotesKind`).

import {
	arr,
	type Brand,
	EpochMs,
	editor,
	type IdOf,
	listOf,
	lit,
	method,
	obj,
	oneOf,
	opt,
	PersonId,
	participant,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { notesPlugin } from "./plugin.ts";

/** A note's id in its notebook: made by the store's `add`. */
export type NoteId = Brand<string, "p4.notes.note">;
export const NoteId = str<NoteId>();

/** A note's text: 1 to 10,000 characters. */
export const NoteText = str({ min: 1, max: 10_000 });

/** Who wrote a note last, as readers see them: a person with their name now, a session's agent, or the server. */
export const Author = union([
	obj({ kind: lit("person"), person: PersonId, name: str() }),
	obj({ kind: lit("agent"), session: SessionId }),
	obj({ kind: lit("server") }),
]);

/** Who wrote a note last (see `Author`). */
export type Author = Static<typeof Author>;

/** A note as readers see it: its id, its text, when it was written last (unique in its notebook), by whom. */
export const Note = obj({ note: NoteId, text: str(), writtenAt: EpochMs, author: Author });

/** A note as readers see it (see `Note`). */
export type Note = Static<typeof Note>;

/**
 * The order a notebook shows its notes in: the last written first (`newest`, while none was set), or the least
 * recently written first (an edit writes a note again, so an edited note moves).
 */
export const NotesOrder = oneOf("newest", "oldest");

/** The order a notebook shows its notes in (see `NotesOrder`). */
export type NotesOrder = Static<typeof NotesOrder>;

/** A page of notes read now, in the order named; `next` goes into `after` for the next page (absent: no more). */
export const NotesPage = obj({ order: NotesOrder, rows: arr(Note), next: opt(str()) });

/** A page of notes read now (see `NotesPage`). */
export type NotesPage = Static<typeof NotesPage>;

/**
 * A notebook: Read sees its notes and order; Write includes Read and adds, edits and removes notes and sets the order.
 */
/** The notes kind's one view (`p4.notes.notes`): the token other plugins name it by ("Opens with", `Recommended`). */
export const NotesView = notesPlugin.view("notes");

export const NotesKind = notesPlugin.thing("notes", {
	version: 1,
	makers: "anyone",
	make: { atLeast: editor },
	// Its one view (`web.tsx` registers exactly these: target §5).
	views: [NotesView],
	state: {
		/** The notebook's order: its stored one, `newest` while none was set; live for every reader, watched or not. */
		order: NotesOrder,
		/** The pages of notes the caller loaded, in the order, with their authors' names; followed only while watched. */
		list: listOf(Note),
	},
	methods: {
		/** Loads the next page of notes into `list`. */
		more: method(),
		/**
		 * A page of notes in the order stored now, from the start or `after` (an earlier page's `next`), read now and
		 * not followed: what a reader that keeps no list (an agent's tool) pages through. An `after` of another order
		 * is refused: read again from the start.
		 */
		page: method(obj({ after: opt(str()) }), NotesPage),
		/** Adds a note, written now by the caller; answers its id. */
		add: method(obj({ text: NoteText }), NoteId),
		/** Replaces a note's text: it is written now, by the caller. */
		edit: method(obj({ note: NoteId, text: NoteText })),
		/** Removes a note. */
		remove: method(obj({ note: NoteId })),
		/** Sets the notebook's order. */
		setOrder: method(obj({ order: NotesOrder })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["order", "list", "more", "page"], atLeast: viewer },
		// An editing tick gives the reading one (target §3): nobody adds notes they can't see.
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "add", "edit", "remove", "setOrder"],
			atLeast: participant,
		},
	},
	defaultTicks: { everyone: ["read", "write"], agents: ["read", "write"], guests: ["read"] },
	/** An optional first note. */
	input: obj({ text: opt(NoteText) }),
});

/** A notebook's id: a thing of `NotesKind`. */
export type NotebookId = IdOf<typeof NotesKind>;
export const NotebookId = str<NotebookId>();
