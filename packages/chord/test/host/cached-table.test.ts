// Tests of `self.cache` on a host (ERNDL-1354, design §10 "Cached tables"): a cache loads every row once before its
// object goes live, a failed load fails the activation `broken`, declarations are checked (also by a reload's staging),
// a host data import or delete keeps it current, an ended attempt's cache is let go of (reads throw, it is collected,
// with an iterator of its rows once that is dropped), a reload while held restarts the owner with its table unchanged,
// with an added index and with a dropped one; and the owner's change feed (`subscribe`, typed by the cache's rows)
// tells each adopted commit once every cache of it adopted; its commit feed (`self.subscribeCommit`, ERNDL-1389) once
// per commit with all of its changed caches, declared before or after them, ended with its attempt with or without a
// cache, inert in staging, each owner of a host data commit told once; and a cache of the owner's records (`map`,
// ERNDL-1380) is typed by them in its reads (`rows()` too, ERNDL-1395), indexes and feed.

import { describe, expect, expectTypeOf, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, byEq, int, lit, local, method, obj, opt, str, union, unknown } from "../../src/contracts/index.ts";
import type { ChordError } from "../../src/data/index.ts";
import { AttemptCaches } from "../../src/host/cached-table.ts";
import { createHost, defineFacet, type FacetHost, type Host, type StoreSelf } from "../../src/host/index.ts";
import type { Writable } from "../../src/state/writable.ts";
import type { ArchivePart } from "../../src/store/archive.ts";
import type { CachedChange, CachedTable, TableCache } from "../../src/store/cache.ts";
import { type CommitChanges, CommitFeed } from "../../src/store/cache-commit.ts";
import type { CachedRow } from "../../src/store/cache-index.ts";
import { CacheRefresh } from "../../src/store/cache-step.ts";
import { host as hostColumn } from "../../src/store/host-column.ts";
import { json } from "../../src/store/json-column.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import { evolveTable } from "../../src/store/table-evolve.ts";
import { unreported } from "../store/cache-world.ts";
import {
	expectCollected,
	flushed,
	holdNextCommit,
	loaded,
	memoryStore,
	metered,
	rejection,
	Session,
	tableIn,
} from "../support.ts";

/** Entries of sessions: each belongs to its session's host; a label and a rank; a JSON note. */
const Entries = defineTable("entries", {
	version: 1,
	columns: {
		id: str(),
		session: hostColumn(Session),
		label: str(),
		rank: int(),
		note: json(obj({ text: str() }), { version: 1 }),
	},
	key: ["id"],
	indexes: { by_label: ["label"] },
});

/** `Entries` with an index by rank: a cache of version 2 may declare one over it. */
const EntriesV2 = evolveTable(Entries, (t) => t.index("by_rank", ["rank"]));

const Store = local("app.entries", {
	version: 1,
	params: {},
	members: { put: method(obj({ id: str(), session: str(), label: str(), rank: int() })), drop: method(str()) },
});

/** What the tests read of each attempt: its cache, by the attempt's order. */
type Seen = { caches: CachedTable<CachedRow, object>[] };

/** Serves `Store` over `table` with a cache of `spec`; each attempt's cache is pushed to `seen`. */
function serve(
	h: FacetHost,
	seen: Seen,
	table: typeof Entries | typeof EntriesV2 = Entries,
	spec: object = { indexes: { byLabel: byEq("label") } },
): void {
	h.serve(Store, (_, self: StoreSelf) => {
		const entries = self.table(table);
		const cache = self.cache(entries, spec as never) as unknown as CachedTable<CachedRow, object>;
		seen.caches.push(cache);
		return {
			put: async ({ id, session, label, rank }, ctx) => {
				const row = { id, session: Session({ id: session }), label, rank, note: { text: "" } };
				await self.tx(async (tx) => tx.put(entries, row), ctx);
				return null;
			},
			drop: async (id, ctx) => {
				await self.tx(async (tx) => tx.delete(entries, { id }), ctx);
				return null;
			},
		};
	});
}

/** A host on `store` serving `Store`, and a reference to it. */
async function started(store: ChordStore, seen: Seen = { caches: [] }) {
	const meter = await metered();
	const { host, errors } = await loaded((h) => serve(h, seen), {
		store,
		telemetry: meter.telemetry,
		context: meter.context,
	});
	const entries = await host.get(Store, {}, context);
	return { ...meter, host, errors, entries, seen };
}

/** The labels of `cache`'s rows under `label`. */
function ids(cache: CachedTable<CachedRow, object>, label: string): string[] {
	return [...cache.index("byLabel").get(label).values()].map((row) => row.id as string).sort();
}

describe("activation", () => {
	it("loads every row once, in pages, before the object goes live", async () => {
		const store = await memoryStore();
		const first = await started(store);
		await Promise.all(
			Array.from({ length: 2500 }, (_, at) =>
				first.entries.put({ id: `e${at}`, session: "S1", label: `l${at % 3}`, rank: at }, context),
			),
		);
		await first.host.close(context);
		const again = await started(store);
		const [cache] = again.seen.caches;
		expect(cache!.size).toBe(2500);
		expect(ids(cache!, "l0").length).toBe(834);
		expect(again.counts()["chord.cache.loaded"]).toBe(2500);
		// The cached columns: every scalar column but the host(...) one; the json(...) one only when listed.
		expect(cache!.get({ id: "e1" })).toEqual({ id: "e1", label: "l1", rank: 1 });
		await again.host.close(context);
	});

	it("a load that cannot read a row fails the activation broken", async () => {
		const store = await memoryStore();
		const first = await started(store);
		await first.entries.put({ id: "e1", session: "S1", label: "a", rank: 1 }, context);
		await first.host.close(context);
		// A note stored at a version newer than the code reads: the cache lists the json(...) column.
		await store.read((executor) => executor.run(`UPDATE "app.entries:entries" SET "note$v" = 5`), context);
		const seen: Seen = { caches: [] };
		const { host } = await loaded((h) => serve(h, seen, Entries, { columns: ["id", "label", "note"] }), { store });
		const failure = (await rejection(host.get(Store, {}, context))) as ChordError;
		expect(failure.message).toContain("note");
		await host.close(context);
	});
});

describe("one owner, one interner", () => {
	it("an id held by rows of two of the owner's tables is interned once, and released when both rows went", async () => {
		const store = await memoryStore();
		const Workspaces = defineTable("workspaces", { version: 1, columns: { ws: str() }, key: ["ws"] });
		const Members = defineTable("members", {
			version: 1,
			columns: { ws: str(), person: str() },
			key: ["ws", "person"],
		});
		const owner = new AttemptCaches(store, new CommitFeed());
		const handles = [await tableIn(store, Workspaces), await tableIn(store, Members)];
		const [workspaces, members] = [
			owner.declare(Workspaces, handles[0]!.sql.table, {}, "owner"),
			owner.declare(Members, handles[1]!.sql.table, {}, "owner"),
		];
		const write = async (put: (changes: TableChanges[]) => void) => {
			const staged: StagedWrite[] = [];
			const changes = handles.map((handle) => new TableChanges(handle, staged));
			put(changes);
			const refresh = new CacheRefresh(changes, context);
			staged.push(refresh.write);
			await store.commit(staged, { admit: () => true, adopt: () => refresh.adopt() }, context);
		};
		await write(([w, m]) => {
			w!.put({ ws: "family" });
			m!.put({ ws: "family", person: "ann" });
		});
		await owner.load(unreported, context);
		// family, and ann: one string each, whichever tables hold them.
		expect(workspaces.interned).toBe(2);
		expect(members.interned).toBe(2);
		await write(([w]) => w!.delete({ ws: "family" }));
		expect(workspaces.interned).toBe(2);
		await write(([, m]) => m!.delete({ ws: "family", person: "ann" }));
		expect(members.interned).toBe(0);
	});
});

describe("the activation's load", () => {
	it("an attempt ended while its load waits in the queue leaves no cache in the store's caches", async () => {
		const store = await memoryStore();
		const host = createHost({ store, onError: () => {} });
		const started = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const inLine = store.inLine.bind(store);
		store.inLine = (work) =>
			inLine(async () => {
				started.resolve();
				await finish.promise;
				return work();
			});
		const loading = host.load([{ name: "@test/app", facet: defineFacet((h) => serve(h, { caches: [] })) }], context);
		await started.promise;
		const closing = host.close(context);
		await flushed();
		finish.resolve();
		await Promise.allSettled([closing, loading]);
		await store.settled();
		expect(store.caches.get("app.entries:entries")).toBeUndefined();
	});

	it("an attempt ended before its load's turn reads nothing; one ended during a page's read files nothing more", async () => {
		const store = await memoryStore();
		const first = await started(store);
		await Promise.all(
			Array.from({ length: 1500 }, (_, at) =>
				first.entries.put({ id: `e${at}`, session: "S1", label: "a", rank: at }, context),
			),
		);
		await first.host.close(context);
		for (const when of ["turn", "page"] as const) {
			const seen: Seen = { caches: [] };
			const host = createHost({ store, onError: () => {} });
			const reached = Promise.withResolvers<void>();
			const go = Promise.withResolvers<void>();
			const [inLine, read] = [store.inLine.bind(store), store.read.bind(store)];
			let reads = 0;
			store.inLine = (work) =>
				inLine(async () => {
					if (when === "turn") {
						reached.resolve();
						await go.promise;
					}
					return work();
				});
			store.read = async (run, ctx) => {
				reads++;
				const rows = await read(run, ctx);
				if (when === "page") {
					reached.resolve();
					await go.promise;
				}
				return rows;
			};
			const loading = host.load([{ name: "@test/app", facet: defineFacet((h) => serve(h, seen)) }], context);
			await reached.promise;
			const closing = host.close(context);
			await flushed();
			go.resolve();
			await Promise.allSettled([closing, loading]);
			await store.settled();
			[store.inLine, store.read] = [inLine, read];
			expect(store.caches.get("app.entries:entries")).toBeUndefined();
			// Ended before its turn: no page read; ended during the first page's read: no second page.
			expect(reads).toBe(when === "turn" ? 0 : 1);
			expect((seen.caches.at(-1) as unknown as TableCache).adoptedSize).toBe(0);
		}
	});
});

describe("declaration", () => {
	it("types a where over the table's non-opt str, int and bool columns, never a host(...) one", () => {
		// Type checks only, never run: a `host(...)` column holds an address, which no `where` compares.
		const typed = (self: StoreSelf) => {
			const entries = self.table(Entries);
			const session = Session({ id: "s" });
			self.cache(entries, { where: { label: "a", rank: 1 } });
			// @ts-expect-error a host(...) column is no where column
			self.cache(entries, { columns: ["id"], where: { session } });
			// @ts-expect-error neither with map
			self.cache(entries, { columns: ["id"], where: { session }, map: (row) => ({ id: row.id }) });
			// @ts-expect-error nor beside a column a where may name
			self.cache(entries, { columns: ["id"], where: { rank: 0, session } });
			const shared = { rank: 0, session };
			// @ts-expect-error nor in a condition declared apart
			self.cache(entries, { columns: ["id"], where: shared });
			// @ts-expect-error nor that one with map
			self.cache(entries, { columns: ["id"], where: shared, map: (row) => ({ id: row.id }) });
			// @ts-expect-error a value of another type
			self.cache(entries, { where: { rank: "1" } });
		};
		expect(typeof typed).toBe("function");
	});

	const refusals: [string, (self: StoreSelf) => void, string][] = [
		[
			"a table this factory did not declare",
			(self) => void self.cache({} as never, {}),
			"not one this factory declared",
		],
		[
			"a table cached twice",
			(self) => {
				const entries = self.table(Entries);
				self.cache(entries, {});
				self.cache(entries, {});
			},
			"cached twice",
		],
		[
			"an uncached column in an index",
			(self) => void self.cache(self.table(Entries), { columns: ["id"], indexes: { x: byEq("label") } }),
			'column "label" is not cached',
		],
		[
			"a host(...) column",
			(self) => void self.cache(self.table(Entries), { columns: ["id", "session"] }),
			"host(...) column",
		],
		[
			"a function as an index",
			(self) => void self.cache(self.table(Entries), { indexes: { x: ((row: unknown) => row) as never } }),
			"expected byEq(...) or byPrefix(...)",
		],
		[
			"an index no table index mirrors",
			(self) => void self.cache(self.table(Entries), { indexes: { x: byEq("rank") } }),
			"no table index starts with rank",
		],
	];

	for (const [what, declare, message] of refusals) {
		it(`refuses ${what}`, async () => {
			const store = await memoryStore();
			const { host } = await loaded(
				(h) =>
					h.serve(Store, (_, self) => {
						declare(self);
						throw new Error("unreachable");
					}),
				{ store },
			);
			expect(((await rejection(host.get(Store, {}, context))) as ChordError).message).toContain(message);
			await host.close(context);
		});
	}

	it("staging refuses a bad spec: the plugin keeps its old code", async () => {
		const store = await memoryStore();
		const { host, entries, seen } = await started(store);
		const facet = defineFacet((h) => serve(h, seen, Entries, { indexes: { x: byEq("rank") } }));
		const report = await host.reload([{ name: "@test/app", facet }], context);
		expect(report.failed.map(({ error }) => (error as Error).message)).toEqual([
			expect.stringContaining("no table index starts with rank"),
		]);
		expect(entries.state.value).toEqual({ kind: "live" });
		await host.close(context);
	});
});

describe("host data", () => {
	/** The parts of `h`'s export of session S1. */
	async function exported(h: Host): Promise<ArchivePart[]> {
		const parts: ArchivePart[] = [];
		for await (const part of h.exportHostData(Session({ id: "S1" }), context)) parts.push(part);
		return parts;
	}

	it("an import and a delete keep the cache current", async () => {
		const source = await started(await memoryStore());
		await source.entries.put({ id: "e1", session: "S1", label: "a", rank: 1 }, context);
		await source.entries.put({ id: "e2", session: "S1", label: "b", rank: 2 }, context);
		const parts = await exported(source.host);
		await source.host.close(context);
		const { host, entries, seen } = await started(await memoryStore());
		await entries.put({ id: "e9", session: "S2", label: "a", rank: 9 }, context);
		const [cache] = seen.caches;
		await host.importHostData(parts, context);
		expect(ids(cache!, "a")).toEqual(["e1", "e9"]);
		expect(ids(cache!, "b")).toEqual(["e2"]);
		await host.deleteHostData(Session({ id: "S1" }), context);
		expect(ids(cache!, "a")).toEqual(["e9"]);
		expect(cache!.size).toBe(1);
		await host.close(context);
	});

	it("a host data delete selects only the rows a cache's where keeps", async () => {
		const seen: Seen = { caches: [] };
		const spec = { where: { rank: 1 }, indexes: { byLabel: byEq("label") } };
		const { host } = await loaded((h) => serve(h, seen, EntriesV2, spec), { store: await memoryStore() });
		const entries = await host.get(Store, {}, context);
		await entries.put({ id: "kept", session: "S1", label: "a", rank: 1 }, context);
		await entries.put({ id: "other", session: "S1", label: "a", rank: 2 }, context);
		const { context: counting, counts } = await metered();
		await host.deleteHostData(Session({ id: "S1" }), counting);
		// Both rows deleted, the kept one alone read back.
		expect(counts()["chord.cache.read_back"]).toBe(1);
		expect(seen.caches[0]!.size).toBe(0);
		await host.close(context);
	});
});

describe("lifecycle", () => {
	it("a reload with the table unchanged: the successor loads afresh, the old cache's reads throw and it is collected", async () => {
		const store = await memoryStore();
		const { host, entries, seen } = await started(store);
		await entries.put({ id: "e1", session: "S1", label: "a", rank: 1 }, context);
		const report = await host.reload([{ name: "@test/app", facet: defineFacet((h) => serve(h, seen)) }], context);
		expect(report.objects).toEqual([{ object: "app.entries", kind: "restarted" }]);
		await flushed();
		// The first attempt's, staging's (checked, never loaded) and the successor's; no local keeps the first.
		expect(() => seen.caches[0]!.size).toThrow(/released|ended/);
		await entries.put({ id: "e2", session: "S1", label: "a", rank: 2 }, context);
		expect(ids(seen.caches[2]!, "a")).toEqual(["e1", "e2"]);
		const collected = new WeakRef(seen.caches[0]!);
		seen.caches.splice(0, 2);
		await expectCollected(collected);
		await host.close(context);
	});

	it("an iterator of an ended attempt's rows holds nothing once dropped: it and the cache are collected", async () => {
		const store = await memoryStore();
		const { host, entries, seen } = await started(store);
		await entries.put({ id: "e1", session: "S1", label: "a", rank: 1 }, context);
		await entries.put({ id: "e2", session: "S1", label: "a", rank: 2 }, context);
		let rows: IterableIterator<CachedRow> | undefined = seen.caches[0]!.rows();
		expect(rows.next().done).toBe(false);
		await host.reload([{ name: "@test/app", facet: defineFacet((h) => serve(h, seen)) }], context);
		await flushed();
		const collected = [new WeakRef(rows), new WeakRef(seen.caches[0]!)];
		rows = undefined;
		seen.caches.splice(0, 2);
		await expectCollected(...collected);
		await host.close(context);
	});

	it("a reload with an added index and one with it dropped", async () => {
		const store = await memoryStore();
		const { host, entries, seen } = await started(store);
		await entries.put({ id: "e1", session: "S1", label: "a", rank: 1 }, context);
		const added = { indexes: { byLabel: byEq("label"), byRank: byEq("rank") } };
		await host.reload([{ name: "@test/app", facet: defineFacet((h) => serve(h, seen, EntriesV2, added)) }], context);
		await flushed();
		await entries.put({ id: "e2", session: "S1", label: "b", rank: 1 }, context);
		const withRank = seen.caches.at(-1)!;
		expect([...withRank.index("byRank").get(1).keys()].sort()).toEqual(["e1", "e2"]);
		await host.reload([{ name: "@test/app", facet: defineFacet((h) => serve(h, seen, EntriesV2)) }], context);
		await flushed();
		const without = seen.caches.at(-1)!;
		expect(() => without.index("byRank")).toThrow('no index "byRank"');
		expect(ids(without, "b")).toEqual(["e2"]);
		await host.close(context);
	});
});

/**
 * Notes with a JSON body (not cached by default) and a JSON text tag, and a tag per note: a commit of `put` writes both
 * tables.
 */
const Notes = defineTable("notes", {
	version: 1,
	columns: {
		id: str(),
		label: str(),
		rank: int(),
		body: json(obj({ text: str() }), { version: 1 }),
		tag: opt(json(str(), { version: 1 })),
	},
	key: ["id"],
	indexes: { by_label: ["label"] },
});

const Tags = defineTable("tags", { version: 1, columns: { id: str() }, key: ["id"] });

const NoteStore = local("app.notes", {
	version: 1,
	params: {},
	members: { put: method(obj({ id: str(), label: str(), rank: int() })) },
});

/** The attempt a listener runs in: its tags cache, its `self`, and its place among the attempts that subscribed. */
type Attempt = { readonly tags: { readonly size: number }; readonly self: StoreSelf; readonly index: number };

/** What a test's listener does with each commit's changes to the notes cache. */
type Listen = (changes: readonly CachedChange<{ readonly rank: number }>[], attempt: Attempt) => void;

/** What each attempt subscribed: its removal, and the attempt's notes cache. */
type Subscribed = { readonly stop: () => void; readonly notes: { subscribe(listener: () => void): () => void } }[];

/** Serves `NoteStore` with caches of both tables; each attempt's factory subscribes `listen` to its notes cache. */
function serveNotes(h: FacetHost, listen: Listen, subscribed: Subscribed): void {
	h.serve(NoteStore, (_, self: StoreSelf) => {
		const [notes, tags] = [self.table(Notes), self.table(Tags)];
		const cachedNotes = self.cache(notes, { indexes: { byLabel: byEq("label") } });
		const cachedTags = self.cache(tags, {});
		const attempt: Attempt = { tags: cachedTags, self, index: subscribed.length };
		const stop = cachedNotes.subscribe((changes) => {
			// Typed by the cache's rows: its cached columns (every scalar one), not the JSON body.
			expectTypeOf(changes[0]!.after!.rank).toEqualTypeOf<number>();
			// @ts-expect-error the body is not cached
			void changes[0]!.after?.body;
			listen(changes, attempt);
		});
		subscribed.push({ stop, notes: cachedNotes });
		return {
			put: async ({ id, label, rank }, ctx) => {
				await self.tx(async (tx) => {
					tx.put(notes, { id, label, rank, body: { text: "" } });
					tx.put(tags, { id });
				}, ctx);
				return null;
			},
		};
	});
}

describe("the change feed", () => {
	it("tells the owner each commit's changes once every cache of the commit adopted, until its removal", async () => {
		const told: unknown[] = [];
		const subscribed: Subscribed = [];
		const listen: Listen = (changes, { tags }) =>
			told.push([changes.map(({ before, after }) => [before?.rank, after?.rank]), tags.size]);
		const { host } = await loaded((h) => serveNotes(h, listen, subscribed), { store: await memoryStore() });
		const notes = await host.get(NoteStore, {}, context);
		await notes.put({ id: "n1", label: "a", rank: 1 }, context);
		await notes.put({ id: "n1", label: "a", rank: 2 }, context);
		// The tags cache adopted the commit's tag before the notes listener ran.
		expect(told).toEqual([
			[[[undefined, 1]], 1],
			[[[1, 2]], 1],
		]);
		subscribed[0]!.stop();
		await notes.put({ id: "n2", label: "a", rank: 1 }, context);
		expect(told.length).toBe(2);
		await host.close(context);
	});

	it("a transaction inside a listener rejects reentrant; a throwing listener is reported and removed, the commit stands", async () => {
		const outcomes: Promise<string>[] = [];
		let calls = 0;
		const listen: Listen = (_changes, { self }) => {
			calls++;
			outcomes.push(
				self
					.tx(async () => null, context)
					.then(
						() => "committed",
						(error: ChordError) => `${error.code}/${error.reason}`,
					),
			);
			throw new Error("listener failed");
		};
		const subscribed: Subscribed = [];
		const { host, errors } = await loaded((h) => serveNotes(h, listen, subscribed), { store: await memoryStore() });
		const notes = await host.get(NoteStore, {}, context);
		await notes.put({ id: "n1", label: "a", rank: 1 }, context);
		expect(await Promise.all(outcomes)).toEqual(["invalid/reentrant"]);
		expect(errors).toEqual([{ kind: "listener_error", error: new Error("listener failed") }]);
		await notes.put({ id: "n2", label: "a", rank: 2 }, context);
		expect(calls).toBe(1);
		await host.close(context);
	});

	it("ends with its attempt: a restarted owner's old listener hears nothing, and its old cache refuses subscribing", async () => {
		const told: string[] = [];
		const subscribed: Subscribed = [];
		const facet = (h: FacetHost) => serveNotes(h, (_changes, { index }) => told.push(`attempt ${index}`), subscribed);
		const { host } = await loaded(facet, { store: await memoryStore() });
		const notes = await host.get(NoteStore, {}, context);
		const report = await host.reload([{ name: "@test/app", facet: defineFacet(facet) }], context);
		expect(report.objects).toEqual([{ object: "app.notes", kind: "restarted" }]);
		await flushed();
		await notes.put({ id: "n1", label: "a", rank: 1 }, context);
		// The first attempt's listener, staging's (never loaded, never told) and the successor's.
		expect(subscribed.length).toBe(3);
		expect(told).toEqual(["attempt 2"]);
		expect(() => subscribed[0]!.notes.subscribe(() => {})).toThrow(/released|ended/);
		await host.close(context);
	});
});

/** What a commit listener of `serveCommits` gets besides the commit: the attempt's caches and `self`, and its place. */
type CommitAttempt = {
	readonly notes: CachedTable<{ readonly id: string; readonly rank: number }, object>;
	readonly tags: CachedTable<{ readonly id: string }, object>;
	readonly self: StoreSelf;
	readonly index: number;
};

/** What each attempt of `serveCommits` declared: its commit listener and its notes cache. */
type Declared = { readonly listener: (commit: CommitChanges) => void; readonly notes: object }[];

/**
 * Serves `NoteStore` with caches of both tables; each attempt's factory subscribes a per-table listener to its notes
 * cache (telling `told`) and `listen` to its commits; each attempt's listener and notes cache are pushed to `declared`.
 */
function serveCommits(
	h: FacetHost,
	listen: (commit: CommitChanges, attempt: CommitAttempt) => void,
	declared: Declared = [],
	told: string[] = [],
): void {
	h.serve(NoteStore, (_, self: StoreSelf) => {
		const [notes, tags] = [self.table(Notes), self.table(Tags)];
		const cachedNotes = self.cache(notes, { indexes: { byLabel: byEq("label") } });
		const cachedTags = self.cache(tags, {});
		cachedNotes.subscribe(() => told.push("notes' listener"));
		const attempt = { notes: cachedNotes, tags: cachedTags, self, index: declared.length };
		const listener = (commit: CommitChanges) => {
			// Typed by each cache's rows.
			expectTypeOf(commit.changes(cachedNotes)[0]?.after?.rank).toEqualTypeOf<number | undefined>();
			expectTypeOf(commit.changes(cachedTags)[0]?.after?.id).toEqualTypeOf<string | undefined>();
			listen(commit, attempt);
		};
		declared.push({ listener, notes: cachedNotes });
		self.subscribeCommit(listener);
		return {
			put: async ({ id, label, rank }, ctx) => {
				await self.tx(async (tx) => {
					tx.put(notes, { id, label, rank, body: { text: "" } });
					if (id !== "untagged") tx.put(tags, { id });
				}, ctx);
				return null;
			},
		};
	});
}

/** The ids each cache of `attempt` changed in `commit`. */
function committed(commit: CommitChanges, { notes, tags }: CommitAttempt): { notes: string[]; tags: string[] } {
	const ids = (changes: readonly CachedChange<{ readonly id: string }>[]) =>
		changes.map(({ before, after }) => (after ?? before)!.id);
	return { notes: ids(commit.changes(notes)), tags: ids(commit.changes(tags)) };
}

/** Marks and flags of sessions: rows of two objects' tables that a session's host data delete removes in one commit. */
const Marks = defineTable("marks", { version: 1, columns: { id: str(), session: hostColumn(Session) }, key: ["id"] });
const Flags = defineTable("flags", { version: 1, columns: { id: str(), session: hostColumn(Session) }, key: ["id"] });

const MarkStore = local("app.marks", {
	version: 1,
	params: {},
	members: { put: method(obj({ id: str(), session: str() })) },
});
const FlagStore = local("app.flags", {
	version: 1,
	params: {},
	members: { put: method(obj({ id: str(), session: str() })) },
});

/** Serves `contract` with a cache of `table`, its commits told to `told` by the ids they removed. */
function serveSessionRows(
	h: FacetHost,
	contract: typeof MarkStore | typeof FlagStore,
	table: typeof Marks | typeof Flags,
	told: string[],
): void {
	h.serve(contract, (_, self: StoreSelf) => {
		const rows = self.table(table);
		const cached = self.cache(rows, {});
		self.subscribeCommit((commit) => {
			const removed = commit.changes(cached).filter(({ after }) => after === undefined);
			told.push(`${table.name}: ${removed.map(({ before }) => before!.id).join(",")}`);
		});
		return {
			put: async ({ id, session }, ctx) => {
				await self.tx(async (tx) => tx.put(rows, { id, session: Session({ id: session }) }), ctx);
				return null;
			},
		};
	});
}

describe("the commit feed", () => {
	it("one call per commit with every changed cache, after both adopted and the per-table listeners ran", async () => {
		const told: string[] = [];
		const listen = (commit: CommitChanges, attempt: CommitAttempt) =>
			told.push(JSON.stringify({ ...committed(commit, attempt), sizes: [attempt.notes.size, attempt.tags.size] }));
		const { host } = await loaded((h) => serveCommits(h, listen, [], told), { store: await memoryStore() });
		const notes = await host.get(NoteStore, {}, context);
		await notes.put({ id: "n1", label: "a", rank: 1 }, context);
		await notes.put({ id: "untagged", label: "a", rank: 1 }, context);
		// The same values again: no cache changed, nothing told.
		await notes.put({ id: "untagged", label: "a", rank: 1 }, context);
		expect(told).toEqual([
			"notes' listener",
			JSON.stringify({ notes: ["n1"], tags: ["n1"], sizes: [1, 1] }),
			"notes' listener",
			JSON.stringify({ notes: ["untagged"], tags: [], sizes: [2, 1] }),
		]);
		await host.close(context);
	});

	it("a transaction inside it rejects reentrant; a throwing listener is reported and removed, the commit stands", async () => {
		const outcomes: Promise<string>[] = [];
		let calls = 0;
		const listen = (_commit: CommitChanges, { self }: CommitAttempt) => {
			calls++;
			outcomes.push(
				self
					.tx(async () => null, context)
					.then(
						() => "committed",
						(error: ChordError) => `${error.code}/${error.reason}`,
					),
			);
			throw new Error("listener failed");
		};
		const { host, errors } = await loaded((h) => serveCommits(h, listen), { store: await memoryStore() });
		const notes = await host.get(NoteStore, {}, context);
		await notes.put({ id: "n1", label: "a", rank: 1 }, context);
		expect(await Promise.all(outcomes)).toEqual(["invalid/reentrant"]);
		expect(errors).toEqual([{ kind: "listener_error", error: new Error("listener failed") }]);
		await notes.put({ id: "n2", label: "a", rank: 2 }, context);
		expect(calls).toBe(1);
		await host.close(context);
	});

	it("ends with its attempt: a restart's old listener hears nothing and is let go of, staging's is inert", async () => {
		const told: number[] = [];
		const declared: Declared = [];
		const facet = (h: FacetHost) => serveCommits(h, (_commit, { index }) => told.push(index), declared);
		const { host } = await loaded(facet, { store: await memoryStore() });
		const notes = await host.get(NoteStore, {}, context);
		await notes.put({ id: "n1", label: "a", rank: 1 }, context);
		const report = await host.reload([{ name: "@test/app", facet: defineFacet(facet) }], context);
		expect(report.objects).toEqual([{ object: "app.notes", kind: "restarted" }]);
		await flushed();
		await notes.put({ id: "n2", label: "a", rank: 2 }, context);
		// The first attempt's listener, staging's (declared, never told) and the successor's.
		expect(declared.length).toBe(3);
		expect(told).toEqual([0, 2]);
		// The ended attempt's cache, still held here, holds its listener no more.
		const kept = declared[0]!.notes;
		const collected = new WeakRef(declared[0]!.listener);
		declared.splice(0, 2);
		await expectCollected(collected);
		expect(kept).toBeDefined();
		await host.close(context);
	});

	it("a listener declared before the object's caches is told", async () => {
		const told: string[] = [];
		const { host } = await loaded(
			(h) =>
				h.serve(NoteStore, (_, self: StoreSelf) => {
					const notes = self.table(Notes);
					let cached: CachedTable<{ readonly id: string }, object> | undefined;
					self.subscribeCommit((commit) => told.push(...commit.changes(cached!).map(({ after }) => after!.id)));
					cached = self.cache(notes, {});
					return {
						put: async ({ id, label, rank }, ctx) => {
							await self.tx(async (tx) => tx.put(notes, { id, label, rank, body: { text: "" } }), ctx);
							return null;
						},
					};
				}),
			{ store: await memoryStore() },
		);
		const notes = await host.get(NoteStore, {}, context);
		await notes.put({ id: "n1", label: "a", rank: 1 }, context);
		expect(told).toEqual(["n1"]);
		await host.close(context);
	});

	for (const withCache of [true, false]) {
		const name = `a listener is let go of with its attempt, its table handle still held (${withCache ? "with" : "without"} a cache)`;
		it(name, async () => {
			const Rows = defineTable("rows", { version: 1, columns: { id: str() }, key: ["id"] });
			const Thing = local("app.thing", { version: 1, params: {}, members: { put: method(str()) } });
			let table: object | undefined;
			let first: WeakRef<object> | undefined;
			const setup = (h: FacetHost) =>
				h.serve(Thing, (_, self: StoreSelf) => {
					const rows = self.table(Rows);
					table ??= rows;
					const listener = () => {};
					first ??= new WeakRef(listener);
					self.subscribeCommit(listener);
					if (withCache) self.cache(rows, {});
					return {
						put: async (id, ctx) => {
							await self.tx(async (tx) => tx.put(rows, { id }), ctx);
							return null;
						},
					};
				});
			const { host } = await loaded(setup, { store: await memoryStore() });
			const thing = await host.get(Thing, {}, context);
			await thing.put("before", context);
			const report = await host.reload([{ name: "@test/app", facet: defineFacet(setup) }], context);
			expect(report.objects).toEqual([{ object: "app.thing", kind: "restarted" }]);
			await thing.put("after", context);
			await host.close(context);
			await expectCollected(first!);
			expect(table).toBeDefined();
		});
	}

	it("a restart during the old attempt's last commit: staging hears nothing, the old listener then the successor's", async () => {
		const store = await memoryStore();
		const trace: string[] = [];
		let attempts = 0;
		const staged = Promise.withResolvers<void>();
		let signal: Writable<string> | undefined;
		const setup = (h: FacetHost) =>
			h.serve(NoteStore, (_, self: StoreSelf) => {
				const at = ++attempts;
				trace.push(`factory ${at}`);
				const notes = self.table(Notes);
				const written = self.writable("initial");
				signal ??= written;
				self.subscribeCommit((commit) => {
					trace.push(`listener ${at}: ${commit.changes(cached).length}`);
					written.set(`commit ${at}`);
				});
				const cached = self.cache(notes, {});
				cached.subscribe(() => written.set(`table ${at}`));
				// The second factory run is the reload's staging.
				if (at === 2) staged.resolve();
				return {
					put: async ({ id, label, rank }, ctx) => {
						await self.tx(async (tx) => tx.put(notes, { id, label, rank, body: { text: "" } }), ctx);
						return null;
					},
				};
			});
		const { host, errors } = await loaded(setup, { store, reloadDrainTimeout: 4000 });
		const notes = await host.get(NoteStore, {}, context);
		const watch = await signal!.watch(context);
		const frames: string[] = [];
		watch.start(async (call) => {
			if (call.kind === "value") frames.push(call.value);
		});
		await flushed();
		frames.length = 0;
		// The old attempt's last commit is admitted and held while the reload stages the new code.
		const hold = holdNextCommit(store);
		const write = notes.put({ id: "old", label: "a", rank: 1 }, context);
		await hold.entered;
		const reloading = host.reload([{ name: "@test/app", facet: defineFacet(setup) }], context);
		try {
			await staged.promise;
		} finally {
			hold.release();
		}
		await write;
		await reloading;
		await notes.put({ id: "new", label: "a", rank: 2 }, context);
		await flushed();
		expect(errors).toEqual([]);
		expect(trace).toEqual(["factory 1", "factory 2", "listener 1: 1", "factory 3", "listener 3: 1"]);
		// The table listener's write and the commit listener's are one frame: the commit's.
		expect(frames).toEqual(["commit 1"]);
		await host.close(context);
	});

	for (const owners of [4, 8, 16]) {
		it(`a host data delete across ${owners} owners reads each changed cache's owner once, each told with every cache emptied`, async () => {
			const Rows = defineTable("rows", {
				version: 1,
				columns: { id: str(), session: hostColumn(Session) },
				key: ["id"],
			});
			const types = Array.from({ length: owners }, (_, at) =>
				local(`app.owner${at}`, { version: 1, params: {}, members: { put: method(str()) } }),
			);
			const caches: TableCache[] = [];
			const seen: number[][] = [];
			let deleting = false;
			const setup = (h: FacetHost) => {
				for (const [at, type] of types.entries()) {
					h.serve(type, (_, self: StoreSelf) => {
						const rows = self.table(Rows);
						// Every handle `self.cache` gives is a `TableCache`.
						caches[at] = self.cache(rows, {}) as unknown as TableCache;
						self.subscribeCommit(() => {
							if (deleting) seen.push(caches.map((cache) => cache.size));
						});
						return {
							put: async (id, ctx) => {
								await self.tx(async (tx) => tx.put(rows, { id, session: Session({ id: "S1" }) }), ctx);
								return null;
							},
						};
					});
				}
			};
			const { host, errors } = await loaded(setup, { store: await memoryStore() });
			for (const type of types) await (await host.get(type, {}, context)).put("row", context);
			let reads = 0;
			for (const cache of caches) {
				const { commits } = cache;
				Object.defineProperty(cache, "commits", {
					get: () => {
						reads++;
						return commits;
					},
				});
			}
			deleting = true;
			await host.deleteHostData(Session({ id: "S1" }), context);
			expect(errors).toEqual([]);
			expect(seen).toEqual(Array.from({ length: owners }, () => Array<number>(owners).fill(0)));
			expect(reads).toBe(owners);
			await host.close(context);
		});
	}

	it("a host data delete changing two objects' caches tells each object once", async () => {
		const told: string[] = [];
		const setup = (h: FacetHost) => {
			serveSessionRows(h, MarkStore, Marks, told);
			serveSessionRows(h, FlagStore, Flags, told);
		};
		const { host } = await loaded(setup, { store: await memoryStore() });
		const [marks, flags] = [await host.get(MarkStore, {}, context), await host.get(FlagStore, {}, context)];
		await marks.put({ id: "m1", session: "S1" }, context);
		await marks.put({ id: "m2", session: "S1" }, context);
		await flags.put({ id: "f1", session: "S1" }, context);
		await flags.put({ id: "f2", session: "S2" }, context);
		told.length = 0;
		await host.deleteHostData(Session({ id: "S1" }), context);
		expect(told.sort()).toEqual(["flags: f1", "marks: m1,m2"]);
		await host.close(context);
	});
});

describe("map", () => {
	/** Schemas a record must hold exactly (type tests). */
	const bare = obj({ id: str() });
	const labelled = obj({ id: str(), label: opt(str()) });
	const required = obj({ id: str(), label: str() });
	const summarised = obj({ id: str(), summary: obj({ label: str() }) });
	const listed = obj({ id: str(), labels: arr(obj({ label: str() })) });
	const open = obj({ id: str(), extra: unknown() });
	const briefOrFullSchema = union([
		obj({ id: str(), kind: lit("brief") }),
		obj({ id: str(), kind: lit("full"), draft: str() }),
	]);
	/** A record of a union: a brief one, or a full one with its draft. */
	const briefOrFull = ({ id, label }: { readonly id: string; readonly label: string }) =>
		label === "" ? { id, kind: "brief" as const } : { id, kind: "full" as const, draft: label };

	/** Serves `NoteStore` with a cache of the owner's records of notes: each note's label, rank and body's length. */
	function serveRecords(h: FacetHost, seen: { cache?: unknown; told: unknown[] }): void {
		h.serve(NoteStore, (_, self: StoreSelf) => {
			const notes = self.table(Notes);
			const records = self.cache(notes, {
				columns: ["id", "label", "rank", "body"],
				map: ({ id, label, rank, body }) => ({ id, label, rank, length: body.text.length }),
				intern: ["label"],
				indexes: { byLabel: byEq("label") },
			});
			// Typed by map's result: its reads, its indexes' entries and its feed.
			type Note = { id: string; label: string; rank: number; length: number };
			expectTypeOf(records.get({ id: "n1" })).toEqualTypeOf<Note | undefined>();
			expectTypeOf(records.index("byLabel").get("a").values().next().value).toEqualTypeOf<Note | undefined>();
			expectTypeOf(records.rows()).toEqualTypeOf<IterableIterator<Note>>();
			records.subscribe((changes) => {
				expectTypeOf(changes[0]!.after).toEqualTypeOf<Note | undefined>();
				seen.told.push(changes.map(({ after }) => after));
			});
			// @ts-expect-error no index of that name
			() => records.index("byRank");
			// @ts-expect-error a json(...) column is read back only when listed
			() => self.cache(notes, { map: ({ id, label, body }) => ({ id, label, body }) });
			// @ts-expect-error an index over a field the record does not keep
			() => self.cache(notes, { map: ({ id }) => ({ id }), indexes: { byLabel: byEq("label") } });
			// @ts-expect-error a record without the key
			() => self.cache(notes, { map: ({ label }) => ({ label }) });
			// @ts-expect-error intern names text columns
			() => self.cache(notes, { map: ({ id, rank }) => ({ id, rank }), intern: ["rank"] });
			// @ts-expect-error str() ones: a json(...) column holding text is none
			() => self.cache(notes, { columns: ["id", "tag"], map: ({ id, tag }) => ({ id, tag }), intern: ["tag"] });
			// @ts-expect-error nor in a cache of rows
			() => self.cache(notes, { columns: ["id", "tag"], intern: ["tag"] });
			() =>
				self.cache(notes, {
					map: (row) => {
						// @ts-expect-error map's row is read-only
						row.label = "x";
						return row;
					},
				});
			// With a schema (to implement a cached member), the record holds exactly its fields, of its types.
			() => {
				const described = self.cache(notes, {
					map: ({ id, label }) => ({ id, label }),
					schema: obj({ id: str(), label: str() }),
				});
				expectTypeOf(described.get({ id: "n1" })).toEqualTypeOf<{ id: string; label: string } | undefined>();
			};
			// @ts-expect-error a field the schema lacks
			() => self.cache(notes, { map: ({ id, label }) => ({ id, label }), schema: obj({ id: str() }) });
			// @ts-expect-error one through a spread
			() => self.cache(notes, { map: (row) => ({ ...row }), schema: obj({ id: str() }) });
			// @ts-expect-error a field the record lacks
			() => self.cache(notes, { map: ({ id }) => ({ id }), schema: obj({ id: str(), label: str() }) });
			// @ts-expect-error a field of another type
			() => self.cache(notes, { map: ({ id, rank }) => ({ id, rank }), schema: obj({ id: str(), rank: str() }) });
			// An optional field, present on some records: fits; one the record never holds: fits too.
			() =>
				self.cache(notes, {
					map: ({ id, label }) => ({ id, ...(label === "" ? {} : { label }) }),
					schema: labelled,
				});
			() => self.cache(notes, { map: ({ id }) => ({ id }), schema: labelled });
			() =>
				// @ts-expect-error a field on some records that the schema lacks
				self.cache(notes, { map: ({ id, label }) => ({ id, ...(label === "" ? {} : { label }) }), schema: bare });
			// @ts-expect-error one member of a union holding a field the schema lacks
			() => self.cache(notes, { map: briefOrFull, schema: obj({ id: str(), kind: str() }) });
			// The union fits a schema that is a union of its members.
			() => self.cache(notes, { map: briefOrFull, schema: briefOrFullSchema });
			// @ts-expect-error a nested object holding a field the schema lacks
			() => self.cache(notes, { map: ({ id, label }) => ({ id, summary: { label, rank: 1 } }), schema: summarised });
			() => self.cache(notes, { map: ({ id, label }) => ({ id, summary: { label } }), schema: summarised });
			// @ts-expect-error an array's elements holding a field the schema lacks
			() => self.cache(notes, { map: ({ id, label }) => ({ id, labels: [{ label, rank: 1 }] }), schema: listed });
			() => self.cache(notes, { map: ({ id, label }) => ({ id, labels: [{ label }] }), schema: listed });
			// @ts-expect-error a field the schema requires that the record only ever holds as undefined
			() => self.cache(notes, { map: ({ id }) => ({ id, label: undefined }), schema: required });
			// @ts-expect-error the same, nested
			() => self.cache(notes, { map: ({ id }) => ({ id, summary: { label: undefined } }), schema: summarised });
			// An unrestricted field (`unknown()`) takes any value: text, an object, an array.
			() => self.cache(notes, { map: ({ id, label }) => ({ id, extra: label }), schema: open });
			() => self.cache(notes, { map: ({ id, label }) => ({ id, extra: { label } }), schema: open });
			() => self.cache(notes, { map: ({ id, label }) => ({ id, extra: [label] }), schema: open });
			() =>
				self.cache(notes, {
					// @ts-expect-error a field the schema requires that the record holds only sometimes
					map: ({ id, label }) => ({ id, ...(label === "" ? {} : { label }) }),
					schema: required,
				});
			seen.cache = records;
			return {
				put: async ({ id, label, rank }, ctx) => {
					await self.tx(async (tx) => tx.put(notes, { id, label, rank, body: { text: "hello" } }), ctx);
					return null;
				},
			};
		});
	}

	it("keeps the owner's records, typed by map: its reads, its indexes and its feed", async () => {
		const seen: { cache?: unknown; told: unknown[] } = { told: [] };
		const { host } = await loaded((h) => serveRecords(h, seen), { store: await memoryStore() });
		const notes = await host.get(NoteStore, {}, context);
		await notes.put({ id: "n1", label: "a", rank: 1 }, context);
		const record = { id: "n1", label: "a", rank: 1, length: 5 };
		const cache = seen.cache as CachedTable<CachedRow, object>;
		expect(cache.get({ id: "n1" })).toEqual(record);
		expect([...cache.index("byLabel").get("a").values()]).toEqual([record]);
		expect(seen.told).toEqual([[record]]);
		await host.close(context);
	});
});
