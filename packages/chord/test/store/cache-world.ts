// The world of the cached-table tests (ERNDL-1354, ERNDL-1380): a links table with indexes of every form, a cache of it
// (of rows, or of the owner's records through `map`) loaded in a store, commits that stage a transaction's writes with
// the caches' refresh (and step checks) as `self.tx` stages them, the oracle (every cached read equals the SQL read of
// the same key or entry, and its rows the stored rows), and the heap a cache takes per row. `cache.test.ts`,
// `cache-step.test.ts`, `cache-index.test.ts` and `cache-check.test.ts` use it.

import { expect } from "vitest";
import { type Context, BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { bool, byEq, byPrefix, int, obj, opt, str } from "../../src/contracts/index.ts";
import { ChordError } from "../../src/data/index.ts";
import type { SqliteValue } from "../../src/sqlite/index.ts";
import { Batch } from "../../src/state/internal.ts";
import { type CacheChange, type CacheSpec, type DeclaredSpec, TableCache } from "../../src/store/cache.ts";
import { type CheckRead, stageCheck } from "../../src/store/cache-check.ts";
import { CommitFeed } from "../../src/store/cache-commit.ts";
import { type CachedRow, prefixesOf, type RowKey } from "../../src/store/cache-index.ts";
import { CacheRefresh } from "../../src/store/cache-step.ts";
import { Interner } from "../../src/store/interner.ts";
import { json } from "../../src/store/json-column.ts";
import type { ColumnRefs } from "../../src/store/query.ts";
import { toSqlite } from "../../src/store/rows.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable, type TableDefinition } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import type { TableHandle } from "../../src/store/table-handle.ts";
import { memoryStore, settledHeap, tableIn } from "../support.ts";

/**
 * Links of things into workspaces: paths for prefix indexes, a sort for ordered ones, a JSON column not cached, and an
 * index by `shown` that a cache keeping only shown links loads by (ERNDL-1390).
 */
export const Links = defineTable("links", {
	version: 1,
	columns: {
		workspace: str(),
		thing: str(),
		path: str(),
		sort: int(),
		shown: bool(),
		note: opt(str()),
		meta: opt(json(obj({ n: int() }), { version: 1 })),
	},
	key: ["workspace", "thing"],
	indexes: {
		by_thing: ["thing"],
		by_path: ["path"],
		by_sort: ["workspace", "sort"],
		in_path: ["workspace", "path"],
		by_shown: ["shown"],
	},
});

/**
 * A cache of every form: `byEq` on one and on two columns, `byPrefix` with and without `where` and within equal
 * workspaces, ordered both ways.
 */
export const SPEC = {
	indexes: {
		here: byEq("workspace"),
		byThing: byEq("thing"),
		pair: byEq("workspace", "thing"),
		under: byPrefix("path"),
		shownUnder: byPrefix("path", { where: { shown: true } }),
		underIn: byPrefix("path", { eq: ["workspace"] }),
	},
	ordered: {
		sorted: { by: byEq("workspace"), order: ["sort"] },
		newest: { by: byEq("workspace"), order: ["sort"], direction: "desc" },
	},
} as const satisfies CacheSpec<ColumnsOf<typeof Links>>;

/**
 * `SPEC` over the owner's records of links: each keeps the key and every column an index reads as stored, adds the
 * path's depth, and leaves out the note.
 */
export const MAPPED: DeclaredSpec = {
	...SPEC,
	map: ({ workspace, thing, path, sort, shown }) => ({
		workspace,
		thing,
		path,
		sort,
		shown,
		depth: (path as string).split("/").length - 1,
	}),
};

/** `SPEC` keeping only the shown links (ERNDL-1390): a link hidden leaves the cache, one shown enters it. */
export const SHOWN: DeclaredSpec = { ...SPEC, where: { shown: true } };

/** `MAPPED` keeping only the shown links: `map` never sees a hidden one. */
export const MAPPED_SHOWN: DeclaredSpec = { ...MAPPED, where: { shown: true } };

/** The column references of a links condition or `set`. */
export type LinkRefs = ColumnRefs<ColumnsOf<typeof Links>>;

/** The columns of a table definition. */
type ColumnsOf<D> = D extends TableDefinition<infer C> ? C : never;

/** A link as `put` takes it. */
export type Link = {
	readonly workspace: string;
	readonly thing: string;
	readonly path: string;
	readonly sort: number;
	readonly shown: boolean;
	readonly note?: string;
	readonly meta?: { readonly n: number };
};

/**
 * A store with the links table, a loaded cache of it and its spec, the batch its commits adopt in, and what its feed
 * told.
 */
export type CacheWorld = {
	readonly store: ChordStore;
	readonly handle: TableHandle;
	readonly cache: TableCache;
	readonly spec: DeclaredSpec;
	readonly batch: Batch;
	readonly feeds: (readonly CacheChange[])[];
};

/** The report of a cache no listener of which throws: a call fails the test where it happens. */
export function unreported(error: unknown): never {
	throw error;
}

/** A fresh world: `rows` put before the cache loads (one commit), then the cache of `spec` loaded. */
export async function cacheWorld(
	rows: readonly Link[] = [],
	spec: DeclaredSpec = SPEC,
	store?: ChordStore,
): Promise<CacheWorld> {
	const at = store ?? (await memoryStore());
	const handle = await tableIn(at, Links);
	const batch = new Batch(() => {}, undefined);
	if (rows.length > 0) {
		const staged: StagedWrite[] = [];
		const changes = new TableChanges(handle, staged);
		for (const row of rows) changes.put(row);
		await at.commit(staged, { admit: () => true, adopt: () => {} }, context);
	}
	const cache = new TableCache(Links, handle.sql.table, spec, new Interner(), new CommitFeed(), "app.store");
	await cache.load(at, unreported, context);
	const feeds: (readonly CacheChange[])[] = [];
	cache.subscribe((changes) => feeds.push(changes));
	return { store: at, handle, cache, spec, batch, feeds };
}

/** What one commit does: its writes, a step check run before them, and a refusal at the end of its step. */
export type Commit = {
	readonly write?: (changes: TableChanges) => void;
	readonly check?: (read: CheckRead) => void;
	/** The step throws after its caches' read-back (a refusal the store rolls back, as a failing write's). */
	readonly refuse?: true;
};

/** What a commit refused at the end of its step rejects with. */
export class Refused extends Error {}

/**
 * Commits one transaction's writes as `self.tx` stages them (its check first, its writes, the caches' refresh),
 * adopted in the world's batch; a refused or rolled-back commit discards the refresh. Not awaited, commits queue into
 * one group.
 */
export async function commit(
	world: CacheWorld,
	{ write, check, refuse }: Commit,
	counting: Context = context,
): Promise<number> {
	const staged: StagedWrite[] = [];
	if (check !== undefined) staged.push(stageCheck(check, () => {}));
	const changes = new TableChanges(world.handle, staged);
	write?.(changes);
	const refresh = new CacheRefresh([changes], counting);
	staged.push(refresh.write);
	if (refuse) {
		staged.push({
			order: "write",
			apply: async () => {
				throw new Refused("refused at the end of the step");
			},
		});
	}
	const fence = { admit: () => true, adopt: () => world.batch.commit(() => refresh.adopt(), counting) };
	try {
		return await world.store.commit(staged, fence, counting);
	} catch (error) {
		refresh.discarded();
		throw error;
	}
}

/** Every row stored, by `SELECT` of the cached columns in key order, as the cache holds it (decoded, mapped). */
async function storedRows(world: CacheWorld, sql: string, params: readonly SqliteValue[]): Promise<CachedRow[]> {
	const rows = await world.store.read(
		(executor) => executor.all<{ [column: string]: SqliteValue }>(sql, ...params),
		context,
	);
	return rows.map((row) => world.cache.recordOf(row, context));
}

/** The ordered indexes of `SPEC` (and `MAPPED`). */
const ORDERED = ["sorted", "newest"];

/**
 * The oracles: every key's cached row equals its stored row, the size the stored count, `rows()` every stored row
 * once (each the row `get` gives), and every entry of every index and ordered index (each value and prefix the stored
 * rows have, and one no row has) equals its SQL read, in order for an ordered one, each row of an entry under its own
 * row key; and the cache, kept current commit by commit, equals a
 * fresh load of the same spec: every row, every index's entries with their form (a one-row map or a `Map`), keys and
 * count, every ordered array, the interned count.
 */
export async function expectExact(world: CacheWorld): Promise<void> {
	const { cache } = world;
	// The rows the spec's `where` keeps (every row without one).
	const held = Object.entries(world.spec.where ?? {});
	const filter = held.length === 0 ? "" : ` WHERE ${held.map(([column]) => `"${column}" = ?`).join(" AND ")}`;
	const all = await storedRows(
		world,
		`SELECT * FROM "${cache.table}"${filter} ORDER BY workspace, thing`,
		held.map(([, value]) => toSqlite(value)),
	);
	expect(cache.size).toBe(all.length);
	for (const row of all) expect(cache.get({ workspace: row.workspace, thing: row.thing })).toEqual(row);
	// `rows()` gives every held row once, each the row `get` gives by its key.
	const rows = [...cache.rows()];
	expect([...rows].sort(byKey)).toEqual(all);
	for (const row of rows) expect(cache.get({ workspace: row.workspace, thing: row.thing })).toBe(row);
	// One interned string per distinct key and index value the rows hold and per prefix entry, none for a row gone.
	const values = new Set(all.flatMap((row) => [row.workspace, row.thing, ...prefixesOf(row.path as string)]));
	expect(cache.interned).toBe(values.size);
	const read = candidates(all);
	for (const [name, list] of Object.entries(read.entries)) {
		const index = cache.index(name);
		for (const values of list) {
			const { sql, params } = index.statement(values);
			const expected = await storedRows(world, `${sql} ORDER BY workspace, thing`, params);
			const entry = index.get(...values);
			expect([...entry.values()].sort(byKey), `${name}(${values.join(", ")})`).toEqual(expected);
			expectKeyed(cache, entry, `${name}(${values.join(", ")})`);
		}
	}
	for (const name of ORDERED) {
		const ordered = cache.ordered(name);
		for (const workspace of read.workspaces) {
			const { sql, params } = ordered.statement([workspace]);
			expect(ordered.rows(workspace), `${name}(${workspace})`).toEqual(await storedRows(world, sql, params));
		}
	}
	await expectAsFresh(world, all, read);
}

/** Each row of `entry` is under its own row key in `cache`, and `entry` gives it by that key. */
function expectKeyed(cache: TableCache, entry: ReadonlyMap<RowKey, CachedRow>, what: string): void {
	for (const [key, row] of entry) {
		expect(key, `${what}: the key of ${JSON.stringify(row)}`).toBe(cache.keyOfRow(row));
		expect(entry.get(key), what).toBe(row);
	}
}

/** The values the oracles read the indexes at: by index name, and the workspaces the ordered ones are read at. */
type Candidates = {
	readonly entries: Record<string, (readonly (string | number | boolean)[])[]>;
	readonly workspaces: readonly string[];
};

/**
 * The values the oracles read each index of `SPEC` at, from rows `all`: each value and prefix the rows have and one
 * no row has; and the workspaces, with one no row has.
 */
function candidates(all: readonly CachedRow[]): Candidates {
	const workspaces = [...new Set(all.map((row) => row.workspace as string)), "absent"];
	const things = [...new Set(all.map((row) => row.thing as string)), "absent"];
	const prefixes = [...new Set(all.flatMap((row) => prefixesOf(row.path as string))), "absent/"];
	const entries = {
		here: workspaces.map((each) => [each]),
		byThing: things.map((each) => [each]),
		pair: all.map((row) => [row.workspace as string, row.thing as string]),
		under: prefixes.map((each) => [each]),
		shownUnder: prefixes.map((each) => [each]),
		underIn: prefixes.flatMap((each) => workspaces.map((workspace) => [each, workspace])),
	};
	return { entries, workspaces };
}

/** The end a fresh cache of an oracle or a measurement is given once read. */
const MEASURED = new ChordError({ code: "released", reason: "ended", message: "measured" });

/**
 * The fresh-build oracle: `world`'s cache, kept current commit by commit, equals a cache of its spec loaded now over
 * the stored rows `all`, read at `read`. The fresh one takes the table's place in the store's caches while it loads;
 * the world's cache takes it back after.
 */
async function expectAsFresh(world: CacheWorld, all: readonly CachedRow[], read: Candidates): Promise<void> {
	const { cache, store } = world;
	const fresh = new TableCache(
		Links,
		world.handle.sql.table,
		world.spec,
		new Interner(),
		new CommitFeed(),
		"app.store",
	);
	await fresh.load(store, unreported, context);
	fresh.end(store, MEASURED);
	store.caches.register(cache);
	expect(cache.size).toBe(fresh.adoptedSize);
	expect(cache.interned).toBe(fresh.interned);
	for (const row of all) {
		const key = { workspace: row.workspace, thing: row.thing };
		expect(cache.get(key)).toEqual(fresh.adopted(fresh.keyOfKey(key)!));
	}
	for (const [name, list] of Object.entries(read.entries)) {
		const [live, built] = [cache.index(name), fresh.index(name)];
		expect(live.size, `${name}: entries`).toBe(built.size);
		for (const values of list) {
			const [kept, loaded] = [live.rowsOf(values), built.rowsOf(values)];
			const what = `${name}(${values.join(", ")})`;
			expect(kept.constructor, `${what}: form`).toBe(loaded.constructor);
			expect([...kept.values()].sort(byKey), what).toEqual([...loaded.values()].sort(byKey));
			expectKeyed(cache, kept, what);
			expectKeyed(fresh, loaded, `${what}, fresh`);
		}
	}
	for (const name of ORDERED) {
		const [live, built] = [cache.ordered(name), fresh.ordered(name)];
		expect(live.size, `${name}: entries`).toBe(built.size);
		for (const workspace of read.workspaces) {
			expect(live.rowsOf([workspace]), `${name}(${workspace})`).toEqual(built.rowsOf([workspace]));
		}
	}
}

/** Rows by key: workspace, then thing (code-unit order is the code-point order of the test's ASCII keys). */
function byKey(a: CachedRow, b: CachedRow): number {
	const x = `${a.workspace as string}\u0000${a.thing as string}`;
	const y = `${b.workspace as string}\u0000${b.thing as string}`;
	return x < y ? -1 : x > y ? 1 : 0;
}

/** A link of `workspace` and `thing` under `path`, sorted at `sort`, shown unless told. */
export function link(workspace: string, thing: string, path: string, sort = 0, shown = true): Link {
	return { workspace, thing, path, sort, shown };
}

/**
 * The heap a cache of `spec` takes per row, loaded over `world`'s rows: the settled heap with it loaded, less the
 * settled heap before (one load, kept reachable until measured; the world's cache takes the table's place back after).
 */
export async function heapPerRow(world: CacheWorld, spec: DeclaredSpec): Promise<number> {
	const base = await settledHeap();
	const cache = new TableCache(Links, world.handle.sql.table, spec, new Interner(), new CommitFeed(), "app.store");
	await cache.load(world.store, unreported, context);
	const loaded = await settledHeap();
	const rows = cache.size;
	cache.end(world.store, MEASURED);
	world.store.caches.register(world.cache);
	return (loaded - base) / rows;
}
