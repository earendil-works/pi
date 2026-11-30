// The notes plugin on the server: the notebooks' store (`store.ts`) and the kind (`thingServer`, target §4, §24). The
// things layer makes, links, admits and deletes notebooks; this file says what a notebook is for one caller: its order,
// the pages of its notes the caller loaded (one Chord list per caller) with their authors' names (`People`), a page
// read now, and the writes. A make's first note is written before the commit that makes the notebook (`making`); its
// notes go when the thing goes (`deleted`).

import {
	type Ctx,
	defineFacet,
	invalid,
	mapShared,
	type P4Principal,
	type Reference,
	type Self,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerOf, People, thingServer } from "@earendil-works/p4/v1/server";
import { type Note, NotesKind, type NotesOrder, type NotesPage } from "./contract.ts";
import { messages } from "./messages.ts";
import { NotesStore, type StoredNote, serveStore } from "./store.ts";

/** How many notes a page holds. */
const PAGE = 50;

/**
 * How many distinct authors of a caller's loaded notes get their names (target §24's bound: one keyed read of at most
 * this many persons, far under SQLite's parameter limit); past that a person shows by id.
 */
const AUTHORS = 1_000;

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, NotesKind, {
		implement: ({ thing, caller, self }) => {
			const store = self.get(NotesStore, {});
			const people = self.get(People, {});
			// Set by the `list` builder, which Chord runs for every caller granted `more`: both are Read's.
			let loaded: NotesList | undefined;
			return {
				order: () => orderOf(self, store, thing),
				list: () => {
					loaded = notesList(self, store, people, thing);
					return loaded.value;
				},
				more: (ctx) => loaded!.more(ctx),
				page: ({ after }, ctx) => pageOf(store, people, { notebook: thing, after }, ctx),
				add: ({ text }, ctx) => store.add({ notebook: thing, text, author: caller }, ctx),
				edit: ({ id, text }, ctx) => store.edit({ notebook: thing, id, text, author: caller }, ctx),
				remove: ({ id }, ctx) => store.remove({ notebook: thing, id }, ctx),
				setOrder: ({ order }, ctx) => store.setOrder({ notebook: thing, order }, ctx),
			};
		},
		/** A new notebook: its first note, if the make gave one, before the commit that makes the thing. */
		making: async ({ thing, input, by }, ctx) => {
			if (input.text === undefined) return;
			await (await ctx.get(NotesStore, {})).add({ notebook: thing, text: input.text, author: callerOf(by) }, ctx);
		},
		/** Its notes and order go with it. The things layer may run this again; `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(NotesStore, {})).clear({ notebook: thing }, ctx);
		},
	});
});

/** The pages one caller loaded, and how to load the next. */
type NotesList = {
	readonly value: Watchable<{ rows: Note[]; moreAfter: boolean }>;
	readonly more: (ctx: Ctx<P4Principal>) => Promise<null>;
};

/** The notebook's order: its stored row, `newest` while none was set. */
function orderOf(
	self: Self<P4Principal>,
	store: Reference<typeof NotesStore>,
	notebook: string,
): Watchable<NotesOrder> {
	const set = self.liveQuery(store.orders.of, { notebook }, { first: 1 });
	return self.derive([set], ([{ rows }]) => rows[0]?.order ?? "newest");
}

/**
 * The caller's loaded pages, with their authors' names. A `listOf` member: the list and every read declared here are
 * followed only while the caller watches `list`. A new order starts the list again at its first page. A change costs
 * what it changed: a note is named once per note object (the list keeps an unchanged note's), all of them again only
 * when the names read change, and the authors' query keeps its arguments while the authors are the same.
 */
function notesList(
	self: Self<P4Principal>,
	store: Reference<typeof NotesStore>,
	people: Reference<typeof People>,
	notebook: string,
): NotesList {
	const args = self.derive([orderOf(self, store, notebook)], ([order]) => ({ notebook, order }));
	const list = self.list("notes", [[store.notes.of, args]], { first: PAGE });
	let authors: { persons: string[] } = { persons: [] };
	const ids = self.derive([list.value], ([{ rows }]) => {
		const persons = personsOf(rows).slice(0, AUTHORS);
		if (persons.length !== authors.persons.length || persons.some((person, i) => person !== authors.persons[i])) {
			authors = { persons };
		}
		return authors;
	});
	const persons = self.liveQuery(people.persons.ofIds, ids, { first: AUTHORS });
	// The names read last and the mapper naming notes by them (a join: mapped again when the names change).
	let naming: { readonly names: readonly PersonName[]; readonly map: (notes: readonly StoredNote[]) => Note[] } = {
		names: [],
		map: namedBy([]),
	};
	const value = self.derive([list.value, persons], ([{ rows, moreAfter }, found]) => {
		if (naming.names !== found.rows) naming = { names: found.rows, map: namedBy(found.rows) };
		return { rows: naming.map(rows), moreAfter };
	});
	return { value, more: (ctx) => list.more(ctx) };
}

/**
 * A page read now, not followed, in the order stored now, its authors named by one read. `next` names its order
 * (`newest:<cursor>`); an `after` of another order is refused: the order changed, read again from the start.
 */
async function pageOf(
	store: Reference<typeof NotesStore>,
	people: Reference<typeof People>,
	{ notebook, after }: { readonly notebook: string; readonly after: string | undefined },
	ctx: Ctx<P4Principal>,
): Promise<NotesPage> {
	const order = (await store.orders.of.page({ notebook }, 1, ctx)).items[0]?.order ?? "newest";
	const prefix = `${order}:`;
	// `after` is the caller's (an agent's): a cursor of another order, or none of ours, is refused.
	if (after !== undefined && !after.startsWith(prefix)) {
		throw invalid("args", "notes: the notebook's order changed; read again from the start (without after)", {
			message: messages.message("orderChanged"),
		});
	}
	const found = await store.notes.of.page(
		{ notebook, order },
		PAGE,
		ctx,
		after === undefined ? {} : { after: after.slice(prefix.length) },
	);
	const persons = personsOf(found.items);
	// No person among the authors: no names to read.
	const names = persons.length === 0 ? [] : (await people.persons.ofIds.page({ persons }, persons.length, ctx)).items;
	return {
		order,
		rows: namedBy(names)(found.items),
		...(found.next === undefined ? {} : { next: `${prefix}${found.next}` }),
	};
}

/** The persons among `notes`' authors, each once, sorted (the same authors are the same query arguments). */
function personsOf(notes: readonly StoredNote[]): string[] {
	return [...new Set(notes.flatMap(({ author }) => (author.kind === "person" ? [author.person] : [])))].sort();
}

/** A person's id and name, as `People` reads them. */
type PersonName = { readonly person: string; readonly name: string };

/**
 * Names notes' authors by `persons` (a person without a name read, past `AUTHORS` or gone, shows their id), each note
 * object once (`mapShared`): an unchanged note keeps its named object.
 */
function namedBy(persons: readonly PersonName[]): (notes: readonly StoredNote[]) => Note[] {
	const names = new Map(persons.map(({ person, name }) => [person, name]));
	return mapShared(({ author, ...note }: StoredNote) =>
		author.kind === "person"
			? { ...note, author: { ...author, name: names.get(author.person) ?? author.person } }
			: { ...note, author },
	);
}
