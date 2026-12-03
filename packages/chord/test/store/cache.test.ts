// Tests of a cached table (ERNDL-1354, design §10 "Cached tables"): it loads every row in key order a page at a time in
// one turn of the commit queue; reads are synchronous and exact; row keys of several columns are short texts of
// interned numbers, a changed row's key of one column its interned value (ERNDL-1382); `rows()` gives every row once
// (ERNDL-1395), allocating per row only the iterator protocol's results (counted; through a step check's overlay, one
// per key walked and row yielded); an ended cache's reads throw; `map` (ERNDL-1380) loads every row through it once,
// refuses a record that does not keep the key's, an index's or an intern field's value, interns the listed columns and
// holds less than the row; the change feed tells each adopted commit once, inside its publication, with its rows before
// and after; a `where` (ERNDL-1390) keeps only the rows holding it, loaded through the table index it mirrors, a column
// of it cached or not, `map` never seeing another row; and distinct ids written and deleted leave no interned value,
// entry or heap behind.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { bool, byEq, int, opt, str } from "../../src/contracts/index.ts";
import { ChordError } from "../../src/data/index.ts";
import { type CachedRowOf, type DeclaredSpec, TableCache } from "../../src/store/cache.ts";
import { CommitFeed } from "../../src/store/cache-commit.ts";
import type { CachedRow } from "../../src/store/cache-index.ts";
import { CacheRefresh } from "../../src/store/cache-step.ts";
import { eq } from "../../src/store/expression.ts";
import { host as hostColumn } from "../../src/store/host-column.ts";
import { Interner } from "../../src/store/interner.ts";
import { TableSql } from "../../src/store/sql.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import { defineTable } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import { holdNextCommit, metered, Session, settledHeap, tableIn } from "../support.ts";
import {
	cacheWorld,
	commit,
	expectExact,
	heapPerRow,
	type LinkRefs,
	Links,
	link,
	MAPPED,
	SHOWN,
	SPEC,
	unreported,
} from "./cache-world.ts";

/**
 * How long loading 2,500 rows may take, checked against SQL and a fresh load: 2.5 s alone, more than vitest's 5 s
 * default under the load of a full gates run (ERNDL-1380's); a bound against a hang, not a measurement.
 */
const LOADED = { timeout: 30_000 };

describe("load", () => {
	it("reads every row in key order, a page of 1,000 at a time", LOADED, async () => {
		const rows = Array.from({ length: 2500 }, (_, at) => link(`w${at % 7}`, `t${at}`, `pi/${at % 5}/`, at));
		const world = await cacheWorld(rows);
		const { context: counting, counts } = await metered();
		const again = new TableCache(Links, world.handle.sql.table, SPEC, new Interner(), new CommitFeed(), "app.store");
		const statements = world.store.read.bind(world.store);
		let reads = 0;
		world.store.read = (read, ctx) => {
			reads++;
			return statements(read, ctx);
		};
		await again.load(world.store, unreported, counting);
		expect(reads).toBe(3);
		expect(again.size).toBe(2500);
		expect(counts()["chord.cache.loaded"]).toBe(2500);
		await expectExact({ ...world, cache: again });
	});

	it("loads in a turn of the commit queue: a commit queued before it is in it, none lands between", async () => {
		const world = await cacheWorld();
		const held = holdNextCommit(world.store);
		const queued = commit(world, { write: (tx) => tx.put(link("w", "a", "p/")) });
		await held.entered;
		const again = new TableCache(Links, world.handle.sql.table, SPEC, new Interner(), new CommitFeed(), "app.store");
		const loading = again.load(world.store, unreported, context);
		held.release();
		await Promise.all([queued, loading]);
		expect(again.size).toBe(1);
		await commit(world, { write: (tx) => tx.put(link("w", "b", "p/")) });
		expect(again.size).toBe(2);
	});
});

describe("types", () => {
	it("a row holds the cached columns: by default every one but json(...) ones, typed as table reads type them", () => {
		type C = NonNullable<(typeof Links)["~columns"]>;
		expectTypeOf<CachedRowOf<C, Record<string, never>>>().toEqualTypeOf<{
			workspace: string;
			thing: string;
			path: string;
			sort: number;
			shown: boolean;
			note?: string;
		}>();
		expectTypeOf<CachedRowOf<C, { columns: readonly ["workspace", "thing", "meta"] }>>().toEqualTypeOf<{
			workspace: string;
			thing: string;
			meta?: { n: number };
		}>();
	});
});

describe("reads", () => {
	it("are synchronous and exact; a key of several columns is a short text of interned numbers", async () => {
		const world = await cacheWorld([link("w1", "a", "p/a/"), link("w2", "b", "p/b/")]);
		const row = world.cache.get({ workspace: "w2", thing: "b" })!;
		expect(row).toEqual({ workspace: "w2", thing: "b", path: "p/b/", sort: 0, shown: true });
		expect(world.cache.keyOfRow(row)).toMatch(/^[0-9a-z]+\.[0-9a-z]+$/);
		expect(world.cache.get({ workspace: "w9", thing: "b" })).toBeUndefined();
		expect(() => world.cache.index("nope")).toThrow('no index "nope"');
		expect(() => world.cache.ordered("nope")).toThrow('no ordered index "nope"');
	});

	it("a change's row key of one column is its row's interned value; a deletion's the key it was read back by", () => {
		const Single = defineTable("single", { version: 1, columns: { id: str(), v: int() }, key: ["id"] });
		const cache = new TableCache(Single, "single", {}, new Interner(), new CommitFeed(), "app.store");
		const made = vi.spyOn(cache, "keyOfRow");
		// Two equal texts, built apart: the read-back's key and the row read back hold different strings.
		const row = { id: ["c", "anonical"].join(""), v: 1 };
		const known = cache.keyOfParams([["canon", "ical"].join("")]);
		cache.intern(row);
		// The rows map keeps the row's interned string, not a second copy from the key's stored values.
		expect(cache.keyOfChange(known, row)).toBe(row.id);
		expect(made).toHaveBeenCalledExactlyOnceWith(row);
		expect(cache.keyOfChange(known, undefined)).toBe(known);
		expect(made).toHaveBeenCalledTimes(1);
	});

	it("an ended cache's reads throw its object's error and its store keeps it current no more", async () => {
		const world = await cacheWorld([link("w", "a", "p/")]);
		const ended = new ChordError({ code: "released", reason: "ended", message: "app.store ended" });
		const { cache, store, handle } = world;
		cache.end(store, ended);
		expect(() => cache.get({ workspace: "w", thing: "a" })).toThrow(ended);
		expect(() => cache.index("here").get("w")).toThrow(ended);
		expect(() => cache.ordered("sorted").rows("w")).toThrow(ended);
		expect(() => cache.rows()).toThrow(ended);
		expect(store.caches.get(handle.sql.table)).toBeUndefined();
	});

	it("rows() gives every row once, the rows themselves, in no stated order", async () => {
		const world = await cacheWorld([link("w1", "a", "p/a/"), link("w2", "b", "p/b/"), link("w1", "c", "p/c/")]);
		const { cache } = world;
		const rows = [...cache.rows()];
		expect(rows.map((row) => row.thing).sort()).toEqual(["a", "b", "c"]);
		expect(rows).toContain(cache.get({ workspace: "w2", thing: "b" }));
		await commit(world, { write: (tx) => tx.delete({ workspace: "w1", thing: "a" }) });
		expect([...cache.rows()].map((row) => row.thing).sort()).toEqual(["b", "c"]);
	});

	it("rows() allocates per row only what a Map's own values() does; through an overlay, a result per key walked and row yielded", () => {
		// The worker samples every allocation of warmed walks over 1,000 and 4,000 rows, interpreted only
		// (`--max-opt=0`, so what ran is what is counted), on the owner's handle, on a step check's view without a
		// group's overlay and on views through one, beside a plain Map's `values()` (the iterator protocol's result per
		// row, V8's) and a copy.
		const worker = fileURLToPath(new URL("./cache.worker.ts", import.meta.url));
		const run = spawnSync(process.execPath, ["--max-opt=0", "--conditions=source", worker], {
			encoding: "utf8",
			timeout: 60_000,
		});
		expect(run.status, run.stderr).toBe(0);
		const bytes = JSON.parse(run.stdout) as { readonly [walk: string]: number };
		// The bytes the 3,000 more rows of the bigger walk cost, as multiples of a Map iterator's result per row.
		const perMapRow = bytes.mapBig! - bytes.mapSmall!;
		const perRows = (walk: string) => (bytes[`${walk}Big`]! - bytes[`${walk}Small`]!) / perMapRow;
		// The control shows the sampler sees a per-row cost beyond the protocol's; rows() has none.
		expect(perRows("copy")).toBeGreaterThan(1);
		expect([perRows("own"), perRows("view")]).toEqual([1, 1]);
		// Through an overlay, one result per adopted key, per key the overlay holds and per row yielded, no entry pair
		// or copy: one row changed, every row updated, every row deleted (nothing yielded).
		expect([perRows("sparse"), perRows("updated"), perRows("deleted")]).toEqual([2, 3, 2]);
	});
});

describe("map", () => {
	it("loads every row through map once: the cache holds the owner's records", async () => {
		const rows = Array.from({ length: 1500 }, (_, at) => link("w", `t${at}`, "pi/a/", at));
		const world = await cacheWorld(rows);
		let calls = 0;
		const again = new TableCache(
			Links,
			world.handle.sql.table,
			{
				...MAPPED,
				map: (row) => {
					calls++;
					return MAPPED.map!(row);
				},
			},
			new Interner(),
			new CommitFeed(),
			"app.store",
		);
		await again.load(world.store, unreported, context);
		expect(calls).toBe(1500);
		expect(again.get({ workspace: "w", thing: "t7" })).toEqual({
			workspace: "w",
			thing: "t7",
			path: "pi/a/",
			sort: 7,
			shown: true,
			depth: 2,
		});
	});

	it("a record that does not keep the key's, an index's or an intern field's value fails the load, naming it", async () => {
		const world = await cacheWorld([{ ...link("w", "a", "pi/a/"), note: "Note" }]);
		for (const [map, field] of [
			[({ workspace, path }: CachedRow) => ({ workspace, path }), "thing"],
			[(row: CachedRow) => ({ ...row, sort: 1 }), "sort"],
			[(row: CachedRow) => ({ ...row, shown: "yes" }), "shown"],
			[({ note, ...row }: CachedRow) => ({ ...row, text: note }), "note"],
			[(row: CachedRow) => ({ ...row, note: (row.note as string).toLowerCase() }), "note"],
		] as const) {
			const spec = { ...SPEC, map, intern: ["note"] };
			const cache = new TableCache(
				Links,
				world.handle.sql.table,
				spec,
				new Interner(),
				new CommitFeed(),
				"app.store",
			);
			await expect(cache.load(world.store, unreported, context)).rejects.toThrow(`in "${field}", the row`);
		}
		// A record whose fields cannot be written: Chord interns them in place.
		const frozen = { ...SPEC, map: (row: CachedRow) => Object.freeze({ ...row }) };
		const cache = new TableCache(
			Links,
			world.handle.sql.table,
			frozen,
			new Interner(),
			new CommitFeed(),
			"app.store",
		);
		await expect(cache.load(world.store, unreported, context)).rejects.toThrow(
			'map\'s record does not let its field "workspace" be written',
		);
		expect(cache.interned).toBe(0);
	});

	it("an absent opt column named like an Object.prototype member is absent: nothing interned, nothing filed", async () => {
		const Vehicles = defineTable("vehicles", {
			version: 1,
			columns: { id: str(), constructor: opt(str()) },
			key: ["id"],
		});
		const world = await cacheWorld();
		const handle = await tableIn(world.store, Vehicles);
		const { sql } = handle;
		const write = async (put: (changes: TableChanges) => void) => {
			const staged: StagedWrite[] = [];
			const changes = new TableChanges(handle, staged);
			put(changes);
			// A refresh with no cache of the table reads nothing back.
			const refresh = new CacheRefresh([changes], context);
			staged.push(refresh.write);
			await world.store.commit(staged, { admit: () => true, adopt: () => refresh.adopt() }, context);
		};
		const vehicles = (changes: TableChanges) => {
			changes.put({ id: "a" });
			changes.put({ id: "b", constructor: "Ford" });
		};
		await write(vehicles);
		const spec = { intern: ["constructor"], indexes: { byMaker: byEq("id", { where: { constructor: "Ford" } }) } };
		for (const each of [spec, { ...spec, map: (row: CachedRow) => ({ ...row }) }]) {
			const cache = new TableCache(Vehicles, sql.table, each, new Interner(), new CommitFeed(), "app.store");
			await cache.load(world.store, unreported, context);
			// a, b and Ford: no inherited function interned for a's absent value, and a filed nowhere.
			expect(cache.interned).toBe(3);
			expect(Object.hasOwn(cache.get({ id: "a" })!, "constructor")).toBe(false);
			expect([cache.index("byMaker").get("a").size, cache.index("byMaker").get("b").size]).toEqual([0, 1]);
			// Its deletion lets go of what it holds: its id, and nothing for its absent value.
			await write((changes) => changes.delete({ id: "a" }));
			expect([cache.size, cache.interned]).toEqual([1, 2]);
			await write(vehicles);
			cache.end(world.store, new ChordError({ code: "released", reason: "ended", message: "measured" }));
		}
	});

	it("interns the listed text columns: one string per distinct value, however many rows hold it", async () => {
		// The last row has no note: an absent `opt(...)` value is interned as nothing.
		const rows = Array.from({ length: 101 }, (_, at) => ({
			...link("w", `t${at}`, "p/"),
			...(at < 100 ? { note: `note ${at % 2}` } : {}),
		}));
		const plain = await cacheWorld(rows, { ...SPEC, intern: ["note"] });
		const mapped = await cacheWorld(rows, {
			...MAPPED,
			map: (row) => ({ ...MAPPED.map!(row), note: row.note }),
			intern: ["note"],
		});
		for (const { cache } of [plain, mapped]) {
			// w, the 101 things, p/ and the two notes.
			expect(cache.interned).toBe(105);
		}
		await commit(plain, { write: (tx) => tx.deleteWhere((row: LinkRefs) => eq(row.workspace, "w")) });
		expect(plain.cache.interned).toBe(0);
	});

	it("a record holds what map keeps: less memory than the row", async () => {
		const rows = Array.from({ length: 20_000 }, (_, at) => ({
			...link("w", `t${at}`, `pi/${crypto.randomUUID()}/`, at),
			note: crypto.randomUUID(),
		}));
		const world = await cacheWorld(rows, {});
		const whole = await heapPerRow(world, {});
		const kept = await heapPerRow(world, { map: ({ workspace, thing }) => ({ workspace, thing }) });
		// A bound, not a measurement (`test/bench/cache.ts` measures through heavy.sh bench, `benchmarks.md`).
		expect(whole - kept).toBeGreaterThan(100);
	});
});

/** Items with a state kept only while "live", an archive flag and a flag no cache holds, each led by its own index. */
const Items = defineTable("items", {
	version: 1,
	columns: { id: str(), state: str(), archivedAt: int(), hidden: bool(), name: str(), note: opt(str()) },
	key: ["id"],
	indexes: { live: ["archivedAt"], by_state: ["state"], by_both: ["hidden", "archivedAt"], by_name: ["name", "id"] },
});

/** A loaded cache of `Items` (rows `rows` put first) by `spec`, and the store's handle of the table. */
async function itemsCache(rows: readonly object[], spec: DeclaredSpec) {
	const world = await cacheWorld();
	const handle = await tableIn(world.store, Items);
	const staged: StagedWrite[] = [];
	const changes = new TableChanges(handle, staged);
	for (const row of rows) changes.put(row);
	await world.store.commit(staged, { admit: () => true, adopt: () => {} }, context);
	const cache = new TableCache(Items, handle.sql.table, spec, new Interner(), new CommitFeed(), "app.store");
	await cache.load(world.store, unreported, context);
	return { world, handle, cache };
}

/** Commits `write`'s writes to `Items` as `self.tx` stages them, the caches' refresh adopted in the world's batch. */
async function commitItems(
	{ world, handle }: Awaited<ReturnType<typeof itemsCache>>,
	write: (changes: TableChanges) => void,
): Promise<void> {
	const staged: StagedWrite[] = [];
	const changes = new TableChanges(handle, staged);
	write(changes);
	const refresh = new CacheRefresh([changes], context);
	staged.push(refresh.write);
	const fence = { admit: () => true, adopt: () => world.batch.commit(() => refresh.adopt(), context) };
	await world.store.commit(staged, fence, context);
}

/** An item of `id` in `state`, archived at `archivedAt` (0: live), hidden or not. */
const item = (id: string, archivedAt = 0, state = "live", hidden = false) => ({
	id,
	state,
	archivedAt,
	hidden,
	name: id,
});

describe("where", () => {
	it("loads only the rows holding it, a page at a time through the table index it mirrors", LOADED, async () => {
		const rows = Array.from({ length: 2500 }, (_, at) =>
			link(`w${at % 7}`, `t${at}`, `pi/${at % 5}/`, at, at % 3 !== 0),
		);
		const world = await cacheWorld(rows, SHOWN);
		expect(world.cache.size).toBe(rows.filter(({ shown }) => shown).length);
		await expectExact(world);
		// The load's last page, as a fresh load runs it: a search of by_shown in key order, no temporary B-tree.
		const select = vi.spyOn(TableSql.prototype, "select");
		try {
			const again = new TableCache(
				Links,
				world.handle.sql.table,
				SHOWN,
				new Interner(),
				new CommitFeed(),
				"app.store",
			);
			await again.load(world.store, unreported, context);
			const { sql, params } = select.mock.results.at(-1)!.value as { sql: string; params: unknown[] };
			const plan = await world.store.read(
				(executor) => executor.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...(params as never[])),
				context,
			);
			expect(plan.map(({ detail }) => detail)).toEqual([
				expect.stringMatching(
					/^SEARCH \S+ USING INDEX \S+:by_shown \(shown=\? AND \(workspace,thing\)>\(\?,\?\)\)$/,
				),
			]);
			again.end(world.store, new ChordError({ code: "released", reason: "ended", message: "done" }));
			world.store.caches.register(world.cache);
		} finally {
			select.mockRestore();
		}
	});

	it("is refused without a table index of its columns then the key, or on a column no where may name", async () => {
		const world = await cacheWorld();
		const table = world.handle.sql.table;
		for (const [where, message] of [
			[{ sort: 1 }, "where: no table index starts with sort, then workspace, thing"],
			[{ note: "n" }, 'where: column "note" is not a non-opt str(), int() or bool() column'],
			[{ meta: 1 }, 'where: column "meta" is not a non-opt str(), int() or bool() column'],
			[{ nope: 1 }, 'where: no column "nope"'],
			[{ shown: "yes" }, 'where: column "shown"'],
			[{}, "where: at least one column"],
			[[true], "where: expected an object of column values"],
		] as const) {
			// Invalid on purpose: JavaScript callers reach these checks.
			const spec = { ...SPEC, where } as never;
			expect(() => new TableCache(Links, table, spec, new Interner(), new CommitFeed(), "app.store")).toThrow(
				message,
			);
		}
		// A `host(...)` column holds an address, never a value a `where` compares (the types refuse it too).
		const Hits = defineTable("hits", {
			version: 1,
			columns: { id: str(), session: hostColumn(Session) },
			key: ["id"],
			indexes: { by_session: ["session"] },
		});
		const where = { columns: ["id"], where: { session: "s" } } as never;
		expect(() => new TableCache(Hits, "hits", where, new Interner(), new CommitFeed(), "app.store")).toThrow(
			'where: column "session" is not a non-opt str(), int() or bool() column',
		);
	});

	it("a str condition is compared in its stored form: kept at the load, after an unrelated update and at a restart", async () => {
		// A lone surrogate, as a label cut by UTF-16 code units: stored (and bound) as U+FFFD.
		const clipped = "\u{1F684}".slice(0, 1);
		const spec = { ...SPEC, where: { path: clipped } };
		const world = await cacheWorld([link("w", "a", clipped)], spec);
		expect(world.cache.size).toBe(1);
		await commit(world, { write: (tx) => tx.update({ workspace: "w", thing: "a" }, { sort: 1 }) });
		expect(world.cache.get({ workspace: "w", thing: "a" })?.sort).toBe(1);
		const restarted = await cacheWorld([], spec, world.store);
		expect([world.cache.size, restarted.cache.size, world.feeds.length]).toEqual([1, 1, 1]);
	});

	it(
		"a where on key columns loads by the primary key, each page through the key columns it leaves free",
		LOADED,
		async () => {
			const rows = [
				...Array.from({ length: 1500 }, (_, at) => link("mine", `t${String(at).padStart(4, "0")}`, "p/")),
				link("other", "b", "p/"),
			];
			const select = vi.spyOn(TableSql.prototype, "select");
			try {
				const world = await cacheWorld(rows, { where: { workspace: "mine" } });
				expect(world.cache.size).toBe(1500);
				// The last page's statement: the free key column's cursor, a seek past the previous page.
				const { sql, params } = select.mock.results.at(-1)!.value as { sql: string; params: unknown[] };
				const plan = await world.store.read(
					(executor) => executor.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...(params as never[])),
					context,
				);
				expect(plan.map(({ detail }) => detail)).toEqual([
					expect.stringMatching(/USING PRIMARY KEY \(workspace=\? AND thing>\?\)$/),
				]);
				// Every key column fixed: at most one row.
				const one = await cacheWorld([], { where: { workspace: "mine", thing: "t0007" } }, world.store);
				expect(one.cache.size).toBe(1);
			} finally {
				select.mockRestore();
			}
		},
	);

	it("a mapped record shares a where column's field only where it keeps its own value: renamed, converted, absent, nothing", async () => {
		// A record converting the field: 257 records, the workspace and their keys interned, not the numbers.
		const rows = Array.from({ length: 257 }, (_, at) => link("w", String(at), "open/", at));
		const converted = await cacheWorld(rows, {
			where: { path: "open/" },
			map: ({ workspace, thing, sort }) => ({ workspace, thing, path: sort }),
		});
		expect(converted.cache.get({ workspace: "w", thing: "42" })).toEqual({ workspace: "w", thing: "42", path: 42 });
		expect(converted.cache.interned).toBe(258);
		// A record leaving it out, under a name an object inherits: nothing taken, nothing written back.
		const Typed = defineTable("typed", {
			version: 1,
			columns: { id: str(), constructor: str() },
			key: ["id"],
			indexes: { by_type: ["constructor"] },
		});
		const handle = await tableIn(converted.store, Typed);
		const staged: StagedWrite[] = [];
		new TableChanges(handle, staged).put({ id: "1", constructor: "card" });
		await converted.store.commit(staged, { admit: () => true, adopt: () => {} }, context);
		const spec = { where: { constructor: "card" }, map: ({ id }: CachedRow) => ({ id }) };
		const typed = new TableCache(Typed, handle.sql.table, spec, new Interner(), new CommitFeed(), "app.store");
		await typed.load(converted.store, unreported, context);
		expect([typed.size, typed.interned, Object.keys(typed.get({ id: "1" })!)]).toEqual([1, 1, ["id"]]);
	});

	it("a column the cache does not hold: read for the check only, and an update of it alone moves the row", async () => {
		const spec = { columns: ["id", "name"], where: { archivedAt: 0 }, indexes: { byName: byEq("name") } };
		const items = await itemsCache([item("a"), item("b", 7)], spec);
		const { cache } = items;
		expect(cache.get({ id: "a" })).toEqual({ id: "a", name: "a" });
		expect(cache.get({ id: "b" })).toBeUndefined();
		const told: unknown[] = [];
		cache.subscribe((changed) => told.push(changed.map(({ before, after }) => [before?.id, after?.id])));
		// Updates assigning only the where's column: their keys are read back.
		await commitItems(items, (changes) => {
			changes.update({ id: "a" }, { archivedAt: 9 });
			changes.update({ id: "b" }, { archivedAt: 0 });
		});
		expect([cache.get({ id: "a" }), cache.get({ id: "b" })]).toEqual([undefined, { id: "b", name: "b" }]);
		expect([...cache.index("byName").get("b").values()]).toEqual([{ id: "b", name: "b" }]);
		expect(told).toEqual([
			[
				["a", undefined],
				[undefined, "b"],
			],
		]);
	});

	it("a cached str column of it and several columns of it: one interned string for every row, every column held", async () => {
		const { cache } = await itemsCache([item("a"), item("b"), item("c", 0, "gone")], { where: { state: "live" } });
		// a, b and "live" once.
		expect([cache.size, cache.interned]).toEqual([2, 3]);
		const both = await itemsCache([item("a"), item("b", 0, "live", true), item("c", 3)], {
			where: { hidden: false, archivedAt: 0 },
		});
		expect([both.cache.get({ id: "a" })?.id, both.cache.size]).toEqual(["a", 1]);
	});

	it("map is never called for a row outside it, at the load and in a commit", async () => {
		const ids: unknown[] = [];
		const map = (row: CachedRow) => {
			ids.push(row.id);
			return { ...row };
		};
		const items = await itemsCache([item("a"), item("b", 7)], { where: { archivedAt: 0 }, map });
		await commitItems(items, (changes) => {
			changes.put(item("c", 5));
			changes.put(item("d"));
		});
		expect(ids).toEqual(["a", "d"]);
		expect(items.cache.size).toBe(2);
	});
});

describe("the change feed", () => {
	it("tells each adopted commit once, inside its batch, with its rows before and after", async () => {
		const world = await cacheWorld([link("w", "a", "p/", 1)]);
		const inside: boolean[] = [];
		world.cache.subscribe(() => inside.push(world.batch.running));
		await commit(world, {
			write: (tx) => {
				tx.update({ workspace: "w", thing: "a" }, { sort: 2 });
				tx.put(link("w", "b", "p/b/"));
			},
		});
		await commit(world, { write: (tx) => tx.delete({ workspace: "w", thing: "a" }) });
		expect(inside).toEqual([true, true]);
		expect(world.feeds.map((changes) => changes.map(({ before, after }) => [before?.sort, after?.thing]))).toEqual([
			[
				[1, "a"],
				[undefined, "b"],
			],
			[[2, undefined]],
		]);
	});
});

describe("the change feed across caches", () => {
	it("tells a commit's changes once every cache of the commit adopted", async () => {
		const world = await cacheWorld();
		const Others = defineTable("others", { version: 1, columns: { id: str() }, key: ["id"] });
		const handle = await tableIn(world.store, Others);
		const others = new TableCache(Others, handle.sql.table, {}, new Interner(), new CommitFeed(), "app.store");
		await others.load(world.store, unreported, context);
		const staged: StagedWrite[] = [];
		const links = new TableChanges(world.handle, staged);
		const rest = new TableChanges(handle, staged);
		links.put(link("w", "a", "p/"));
		rest.put({ id: "a" });
		const refresh = new CacheRefresh([links, rest], context);
		staged.push(refresh.write);
		const seen: number[][] = [];
		world.cache.subscribe(() => seen.push([world.cache.size, others.size]));
		others.subscribe(() => seen.push([world.cache.size, others.size]));
		const fence = { admit: () => true, adopt: () => world.batch.commit(() => refresh.adopt(), context) };
		await world.store.commit(staged, fence, context);
		expect(seen).toEqual([
			[1, 1],
			[1, 1],
		]);
	});
});

describe("memory", () => {
	it("distinct ids written and deleted return the interned values, entries and heap to their base", async () => {
		const world = await cacheWorld();
		const round = async (from: number) => {
			const ids = Array.from({ length: 2000 }, (_, at) => `${crypto.randomUUID()}-${from + at}`);
			await commit(world, {
				write: (tx) => {
					for (const id of ids) tx.put(link(id, crypto.randomUUID(), `pi/${id}/`));
				},
			});
			await commit(world, { write: (tx) => tx.deleteWhere((row: LinkRefs) => eq(row.shown, true)) });
		};
		await round(0);
		world.feeds.length = 0;
		const base = await settledHeap();
		for (let each = 1; each <= 5; each++) {
			await round(each * 2000);
			world.feeds.length = 0;
		}
		expect(world.cache.size).toBe(0);
		expect(world.cache.interned).toBe(0);
		for (const index of world.cache.filings) expect(index.size).toBe(0);
		// 10,000 links came and went; what stays is noise (well under a row's 300 bytes each).
		expect((await settledHeap()) - base).toBeLessThan(1_000_000);
	});
});
