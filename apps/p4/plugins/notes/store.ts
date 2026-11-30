// The notes store on the server (`NotesStore`, target §24): every notebook's notes and its order, keyed by the
// notebook's thing id (the thing itself, its name and where it is linked are the things layer's), their named queries,
// and every write. A notebook's notes and order live as long as its thing: the kind's `deleted` clears them. Server
// code of this plugin only: it checks no caller (the things layer admits them).

import {
	Caller,
	defineTable,
	eq,
	type FacetHost,
	int,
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
import { NotesOrder, NoteText } from "./contract.ts";
import { messages } from "./messages.ts";

/** A note as stored: the author as their admission said (a person's id, not their name). */
export const StoredNote = obj({ id: str(), text: str(), at: int(), author: Caller });

/** A note as stored (see `StoredNote`). */
export type StoredNote = Static<typeof StoredNote>;

/** Every notebook's notes and order, keyed by the notebook's thing id; its named queries and every write. */
export const NotesStore = local("notes.store", {
	version: 1,
	params: {},
	members: {
		/** Notebook `notebook`'s notes in `order`. */
		notes: queries(StoredNote, { of: obj({ notebook: str(), order: NotesOrder }) }),
		/** Notebook `notebook`'s order; none while none was set (`newest`). */
		orders: queries(obj({ order: NotesOrder }), { of: obj({ notebook: str() }) }),
		/** Adds a note to `notebook`, written now by `author`; answers its id. */
		add: method(obj({ notebook: str(), text: NoteText, author: Caller }), str()),
		/** Replaces note `id`'s text: written now, by `author`. Refused for a note the notebook doesn't have. */
		edit: method(obj({ notebook: str(), id: str(), text: NoteText, author: Caller })),
		/** Removes note `id`. Refused for a note the notebook doesn't have. */
		remove: method(obj({ notebook: str(), id: str() })),
		/** Sets notebook `notebook`'s order. */
		setOrder: method(obj({ notebook: str(), order: NotesOrder })),
		/** Removes a notebook's notes and order. Safe to repeat. */
		clear: method(obj({ notebook: str() })),
	},
});

/** One row per note. Index `by_time`: a notebook's notes in the order they were written last. */
const Rows = defineTable("notes.rows", {
	version: 1,
	columns: { notebook: str(), id: str(), text: str(), at: int(), author: json(Caller, { version: 1 }) },
	key: ["notebook", "id"],
	indexes: { by_time: ["notebook", "at"] },
});

/** One row per notebook whose order someone set; no row means `newest`. */
const Orders = defineTable("notes.orders", {
	version: 1,
	columns: { notebook: str(), order: json(NotesOrder, { version: 1 }) },
	key: ["notebook"],
});

/** Serves `NotesStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(NotesStore, (_params, self) => {
		const rows = self.table(Rows);
		const orders = self.table(Orders);
		/**
		 * When a note of `notebook` written now is: now, or just after its newest note, so `at` stays unique in a
		 * notebook and the last written stays first also within one millisecond (index `by_time`, one row).
		 */
		const nextAt = async (tx: Tx, notebook: string) => {
			const last = query(Rows)
				.where((note) => eq(note.notebook, notebook))
				.orderBy((note) => note.at, "desc");
			const [newest] = (await tx.page(rows, last, 1)).items;
			return Math.max(Date.now(), (newest?.at ?? 0) + 1);
		};
		return {
			notes: self.queries(
				rows,
				{ map: ({ id, text, at, author }) => ({ id, text, at, author }), reads: ["id", "text", "at", "author"] },
				{
					// Index `by_time`: the notebook fixed, then `at` either way.
					of: ({ notebook, order }: { notebook: string; order: NotesOrder }) =>
						query(Rows)
							.where((note) => eq(note.notebook, notebook))
							.orderBy((note) => note.at, order === "newest" ? "desc" : "asc"),
				},
			),
			orders: self.queries(
				orders,
				{ map: ({ order }) => ({ order }), reads: ["order"] },
				{
					// The key.
					of: ({ notebook }: { notebook: string }) => query(Orders).where((row) => eq(row.notebook, notebook)),
				},
			),
			add: async ({ notebook, text, author }, ctx) => {
				const id = crypto.randomUUID();
				await self.tx(async (tx) => {
					tx.put(rows, { notebook, id, text, at: await nextAt(tx, notebook), author });
					return null;
				}, ctx);
				return id;
			},
			edit: ({ notebook, id, text, author }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { notebook, id })) === undefined) throw noNote(notebook, id);
					tx.update(rows, { notebook, id }, { text, at: await nextAt(tx, notebook), author });
					return null;
				}, ctx),
			remove: ({ notebook, id }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { notebook, id })) === undefined) throw noNote(notebook, id);
					tx.delete(rows, { notebook, id });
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
					tx.deleteWhere(rows, (note) => eq(note.notebook, notebook));
					tx.delete(orders, { notebook });
					return null;
				}, ctx),
		};
	});
}

/** The refusal of a note the notebook doesn't have (removed meanwhile, or another notebook's). */
function noNote(notebook: string, id: string) {
	return invalid("args", `notes: ${notebook} has no note ${id}`, { message: messages.message("noNote") });
}
