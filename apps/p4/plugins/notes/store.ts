// The notes store on the server (`NotesStore`, target §24): every notebook's notes and its order, keyed by the
// notebook's thing id (the thing itself, its name and where it is linked are the things layer's), their named queries,
// and every write. A notebook's notes and order live as long as its thing: the kind's `deleted` clears them. Server
// code of this plugin only: it checks no caller (the things layer admits them).

import {
	Caller,
	defineTable,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	invalid,
	json,
	local,
	method,
	obj,
	type P4Principal,
	queries,
	query,
	type Static,
	str,
	type Tx,
} from "@earendil-works/p4/v1";
import { NotebookId, NoteId, NotesOrder, NoteText } from "./contract.ts";
import { messages } from "./messages.ts";

/** A note as stored: the author as their admission said (a person's id, not their name). */
export const StoredNote = obj({ note: NoteId, text: str(), writtenAt: EpochMs, author: Caller });

/** A note as stored (see `StoredNote`). */
export type StoredNote = Static<typeof StoredNote>;

/** Every notebook's notes and order, keyed by the notebook's thing id; its named queries and every write. */
export const NotesStore = local("notes.store", {
	version: 1,
	params: {},
	members: {
		/** Notebook `notebook`'s notes in `order`. */
		notes: queries(StoredNote, { ofNotebook: obj({ notebook: NotebookId, order: NotesOrder }) }),
		/** Notebook `notebook`'s order; none while none was set (`newest`). */
		orders: queries(obj({ order: NotesOrder }), { ofNotebook: obj({ notebook: NotebookId }) }),
		/** Adds a note to `notebook`, written now by `author`; answers its id. */
		add: method(obj({ notebook: NotebookId, text: NoteText, author: Caller }), NoteId),
		/** Replaces note `note`'s text: written now, by `author`. Refused for a note the notebook doesn't have. */
		edit: method(obj({ notebook: NotebookId, note: NoteId, text: NoteText, author: Caller })),
		/** Removes note `note`. Refused for a note the notebook doesn't have. */
		remove: method(obj({ notebook: NotebookId, note: NoteId })),
		/** Sets notebook `notebook`'s order. */
		setOrder: method(obj({ notebook: NotebookId, order: NotesOrder })),
		/** Removes a notebook's notes and order. Safe to repeat. */
		clear: method(obj({ notebook: NotebookId })),
	},
});

/** Version 1 of `Rows`: the note's id was `id`, its time `at`. */
export const RowsV1 = defineTable("notes.rows", {
	version: 1,
	columns: { notebook: NotebookId, id: NoteId, text: str(), at: EpochMs, author: json(Caller, { version: 1 }) },
	key: ["notebook", "id"],
	indexes: { by_time: ["notebook", "at"] },
});

/**
 * One row per note. Index `by_time`: a notebook's notes in the order they were written last. Version 2 names the
 * note's id `note` and its time `writtenAt`.
 */
const Rows = evolveTable(RowsV1, (t) => t.rename("id", "note").rename("at", "writtenAt"));

/** One row per notebook whose order someone set; no row means `newest`. */
const Orders = defineTable("notes.orders", {
	version: 1,
	columns: { notebook: NotebookId, order: json(NotesOrder, { version: 1 }) },
	key: ["notebook"],
});

/** Serves `NotesStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(NotesStore, (_params, self) => {
		const rows = self.table(Rows);
		const orders = self.table(Orders);
		/**
		 * When a note of `notebook` written now is: now, or just after its newest note, so `writtenAt` stays unique in
		 * a notebook and the last written stays first also within one millisecond (index `by_time`, one row).
		 */
		const nextAt = async (tx: Tx, notebook: NotebookId): Promise<EpochMs> => {
			const last = query(Rows)
				.where((row) => eq(row.notebook, notebook))
				.orderBy((row) => row.writtenAt, "desc");
			const [newest] = (await tx.page(rows, last, 1)).items;
			// Arithmetic on a time answers a number: one past the newest note's is still a time in ms.
			return Math.max(epochNow(), (newest?.writtenAt ?? 0) + 1) as EpochMs;
		};
		return {
			notes: self.queries(
				rows,
				{
					map: ({ note, text, writtenAt, author }) => ({ note, text, writtenAt, author }),
					reads: ["note", "text", "writtenAt", "author"],
				},
				{
					// Index `by_time`: the notebook fixed, then `writtenAt` either way.
					ofNotebook: ({ notebook, order }: { notebook: NotebookId; order: NotesOrder }) =>
						query(Rows)
							.where((row) => eq(row.notebook, notebook))
							.orderBy((row) => row.writtenAt, order === "newest" ? "desc" : "asc"),
				},
			),
			orders: self.queries(
				orders,
				{ map: ({ order }) => ({ order }), reads: ["order"] },
				{
					// The key.
					ofNotebook: ({ notebook }: { notebook: NotebookId }) =>
						query(Orders).where((row) => eq(row.notebook, notebook)),
				},
			),
			add: async ({ notebook, text, author }, ctx) => {
				// A note's id is made here.
				const note = crypto.randomUUID() as NoteId;
				await self.tx(async (tx) => {
					tx.put(rows, { notebook, note, text, writtenAt: await nextAt(tx, notebook), author });
					return null;
				}, ctx);
				return note;
			},
			edit: ({ notebook, note, text, author }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { notebook, note })) === undefined) throw noNote(notebook, note);
					tx.update(rows, { notebook, note }, { text, writtenAt: await nextAt(tx, notebook), author });
					return null;
				}, ctx),
			remove: ({ notebook, note }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { notebook, note })) === undefined) throw noNote(notebook, note);
					tx.delete(rows, { notebook, note });
					return null;
				}, ctx),
			setOrder: ({ notebook, order }, ctx) =>
				self.tx(async (tx) => {
					tx.put(orders, { notebook, order });
					return null;
				}, ctx),
			clear: ({ notebook }, ctx) =>
				self.tx(async (tx) => {
					// The key's prefix: one statement.
					tx.deleteWhere(rows, (row) => eq(row.notebook, notebook));
					tx.delete(orders, { notebook });
					return null;
				}, ctx),
		};
	});
}

/** The refusal of a note the notebook doesn't have (removed meanwhile, or another notebook's). */
function noNote(notebook: NotebookId, note: NoteId) {
	return invalid("args", `notes: ${notebook} has no note ${note}`, { message: messages.message("noNote") });
}
