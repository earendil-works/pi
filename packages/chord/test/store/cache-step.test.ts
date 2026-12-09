// Tests of cached tables in the commit step (ERNDL-1354, design §10 "Cached tables"): a keyed write names its key, a
// bulk write the keys of its condition, each read back by key after the writes (the database evaluates expressions);
// an update of no cached column is no change; a group's later step reads its earlier steps' changes; a refused step
// replayed alone adopts only its own; adoption is commit by commit; and after random writes, refusals and groups,
// every cached read equals the SQL read of the same key or entry, for rows and for the owner's records (ERNDL-1380: a
// change its record leaves equal is no change, a record that does not keep an index field's value refuses its commit),
// and for a cache of the rows a `where` keeps (ERNDL-1390: a row leaving it leaves the cache, one entering it enters,
// one outside both times is no change, 10,000 leaving at once let go of).

import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { add, concat, eq, gt, lt, prefix, replacePrefix } from "../../src/store/expression.ts";
import { Step } from "../../src/store/step.ts";
import type { TableChanges } from "../../src/store/table-changes.ts";
import { COUNTS_COMPILES } from "../sqlite/helpers.ts";
import { compileCountingStore, expectCollected, metered, rejection } from "../support.ts";
import {
	cacheWorld,
	commit,
	expectExact,
	type Link,
	type LinkRefs,
	link,
	MAPPED,
	MAPPED_SHOWN,
	Refused,
	SHOWN,
	SPEC,
	unreported,
} from "./cache-world.ts";

/** The things of `rows`, in key order. */
function things(rows: ReadonlyMap<unknown, { readonly thing?: unknown }> | readonly { readonly thing?: unknown }[]) {
	return [...rows.values()].map((row) => row.thing).sort();
}

describe("keyed writes", () => {
	it("files a new row in every index it belongs to, and refiles a replaced one", async () => {
		const world = await cacheWorld();
		await commit(world, { write: (tx) => tx.put(link("w1", "a", "pi/a/", 2)) });
		expect(things(world.cache.index("here").get("w1"))).toEqual(["a"]);
		expect(things(world.cache.index("under").get("pi/"))).toEqual(["a"]);
		await commit(world, { write: (tx) => tx.put(link("w1", "a", "pi/b/", 2, false)) });
		expect(world.cache.index("under").get("pi/a/").size).toBe(0);
		expect(things(world.cache.index("under").get("pi/b/"))).toEqual(["a"]);
		expect(world.cache.index("shownUnder").get("pi/b/").size).toBe(0);
		await expectExact(world);
	});

	it("an update of a cached column refiles the row; one of no cached column reads nothing back and tells nothing", async () => {
		const { context: counting, counts } = await metered();
		const world = await cacheWorld([link("w1", "a", "pi/a/", 2), link("w1", "b", "pi/b/", 1)]);
		await commit(world, { write: (tx) => tx.update({ workspace: "w1", thing: "a" }, { sort: 0 }) }, counting);
		expect(
			world.cache
				.ordered("sorted")
				.rows("w1")
				.map((row) => row.thing),
		).toEqual(["a", "b"]);
		expect(counts()["chord.cache.read_back"]).toBe(1);
		// `meta` is a json(...) column the cache does not hold.
		await commit(world, { write: (tx) => tx.update({ workspace: "w1", thing: "a" }, { meta: { n: 1 } }) }, counting);
		expect(world.feeds.length).toBe(1);
		expect(counts()["chord.cache.read_back"]).toBe(1);
		await expectExact(world);
	});

	it("a delete unfiles the row; a key written twice in one transaction is read back once, its last state", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/", 2)]);
		await commit(world, { write: (tx) => tx.delete({ workspace: "w1", thing: "a" }) });
		expect(world.cache.size).toBe(0);
		expect(world.cache.index("here").size).toBe(0);
		await commit(world, {
			write: (tx) => {
				tx.put(link("w1", "b", "pi/b/", 1));
				tx.update({ workspace: "w1", thing: "b" }, { sort: 5 });
				tx.put(link("w1", "c", "pi/c/", 1));
				tx.delete({ workspace: "w1", thing: "c" });
			},
		});
		expect(world.feeds.at(-1)!.map(({ key, after }) => [key, after?.sort])).toEqual([
			[world.cache.keyOfKey({ workspace: "w1", thing: "b" }), 5],
		]);
		await expectExact(world);
	});

	it("reads an expression update back as stored: the database decides the values", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/", 2)]);
		await commit(world, {
			write: (tx) =>
				tx.update({ workspace: "w1", thing: "a" }, (row: LinkRefs) => ({
					path: concat(row.path, "x/"),
					sort: add(row.sort, 3),
				})),
		});
		expect(world.cache.get({ workspace: "w1", thing: "a" })).toMatchObject({ path: "pi/a/x/", sort: 5 });
		await commit(world, {
			write: (tx) =>
				tx.update({ workspace: "w1", thing: "a" }, (row: LinkRefs) => ({
					path: replacePrefix(row.path, "pi/a/", "pi/z/"),
				})),
		});
		expect(things(world.cache.index("under").get("pi/z/x/"))).toEqual(["a"]);
		await expectExact(world);
	});

	it("an unchanged row is no change: a put of the same values tells nothing", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/", 2)]);
		const before = world.cache.get({ workspace: "w1", thing: "a" });
		await commit(world, { write: (tx) => tx.put(link("w1", "a", "pi/a/", 2)) });
		expect(world.feeds).toEqual([]);
		expect(world.cache.get({ workspace: "w1", thing: "a" })).toBe(before);
	});

	it("a change its record leaves equal is no change: the note read back, the record kept, nothing told", async () => {
		const { context: counting, counts } = await metered();
		const world = await cacheWorld([link("w1", "a", "pi/a/", 2)], MAPPED);
		const before = world.cache.get({ workspace: "w1", thing: "a" });
		expect(before).toEqual({ workspace: "w1", thing: "a", path: "pi/a/", sort: 2, shown: true, depth: 2 });
		await commit(world, { write: (tx) => tx.update({ workspace: "w1", thing: "a" }, { note: "n" }) }, counting);
		expect(counts()["chord.cache.read_back"]).toBe(1);
		expect(world.feeds).toEqual([]);
		expect(world.cache.get({ workspace: "w1", thing: "a" })).toBe(before);
		await commit(world, { write: (tx) => tx.update({ workspace: "w1", thing: "a" }, { path: "pi/a/b/" }) });
		expect(world.feeds.map((changes) => changes.map(({ after }) => after?.depth))).toEqual([[3]]);
		await expectExact(world);
	});
});

describe("bulk writes", () => {
	it("an updateWhere moves rows between entries: its condition's keys, selected before it runs", async () => {
		const world = await cacheWorld([
			link("w1", "a", "pi/a/", 1),
			link("w1", "b", "pi/a/b/", 2),
			link("w2", "c", "pi/c/", 3),
		]);
		await commit(world, {
			write: (tx) =>
				tx.updateWhere(
					(row: LinkRefs) => prefix(row.path, "pi/a/"),
					(row: LinkRefs) => ({ path: replacePrefix(row.path, "pi/a/", "pi/c/a/") }),
				),
		});
		expect(world.cache.index("under").get("pi/a/").size).toBe(0);
		expect(things(world.cache.index("under").get("pi/c/"))).toEqual(["a", "b", "c"]);
		await expectExact(world);
	});

	it("a deleteWhere by an indexed and by an unindexed column", async () => {
		const world = await cacheWorld([
			link("w1", "a", "pi/a/", 1),
			link("w1", "b", "pi/b/", 2),
			link("w2", "c", "pi/c/", 3),
		]);
		await commit(world, { write: (tx) => tx.deleteWhere((row: LinkRefs) => eq(row.thing, "a")) });
		expect(things(world.cache.index("here").get("w1"))).toEqual(["b"]);
		await commit(world, { write: (tx) => tx.deleteWhere((row: LinkRefs) => gt(row.sort, 2)) });
		expect(world.cache.index("here").get("w2").size).toBe(0);
		await expectExact(world);
	});

	it("an updateWhere of no cached column selects nothing and reads nothing back", async () => {
		const { context: counting, counts } = await metered();
		const world = await cacheWorld([link("w1", "a", "pi/a/", 1)]);
		await commit(
			world,
			{ write: (tx) => tx.updateWhere((row: LinkRefs) => lt(row.sort, 5), { meta: { n: 2 } }) },
			counting,
		);
		// The update and the metadata: no key selection, no read-back.
		expect(counts()["chord.store.statements"]).toBe(2);
		expect(counts()["chord.cache.read_back"]).toBeUndefined();
		expect(world.feeds).toEqual([]);
	});
});

describe("group commit", () => {
	it("a later step reads an earlier step's change as its row before; adoption is commit by commit", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/", 1)]);
		const first = commit(world, { write: (tx) => tx.put(link("w1", "a", "pi/a/", 2)) });
		const second = commit(world, { write: (tx) => tx.put(link("w1", "a", "pi/a/", 3)) });
		await Promise.all([first, second]);
		expect(world.feeds.map((changes) => changes.map(({ before, after }) => [before?.sort, after?.sort]))).toEqual([
			[[1, 2]],
			[[2, 3]],
		]);
		await expectExact(world);
	});

	it("a refused step in a group is replayed alone and adopts only its own; the others adopt theirs", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/", 1)]);
		const first = commit(world, { write: (tx) => tx.put(link("w1", "b", "pi/b/", 1)) });
		// Refused after its read-back: the group rolls back, its commits run again alone.
		const refused = commit(world, { write: (tx) => tx.put(link("w1", "c", "pi/c/", 1)), refuse: true });
		const third = commit(world, { write: (tx) => tx.put(link("w1", "d", "pi/d/", 1)) });
		const [, outcome] = await Promise.allSettled([first, refused, third]);
		expect(outcome.status === "rejected" && outcome.reason).toBeInstanceOf(Refused);
		expect(things(world.cache.index("here").get("w1"))).toEqual(["a", "b", "d"]);
		expect(world.feeds.length).toBe(2);
		// w1; a, b, d; their paths and the prefix "pi/": "c" and "pi/c/" were let go of with the refused step.
		expect(world.cache.interned).toBe(8);
		await expectExact(world);
		// The rolled-back group's read-backs hold nothing: with every row gone, nothing is interned.
		await commit(world, { write: (tx) => tx.deleteWhere((row: LinkRefs) => eq(row.workspace, "w1")) });
		expect(world.cache.interned).toBe(0);
	});

	it.each([
		["rows", SPEC],
		["the owner's records", MAPPED],
	] as const)(
		"a read-back failing midway releases what it took, alone and in a group replayed alone (%s)",
		async (_, of) => {
			const spec = { ...of, columns: ["workspace", "thing", "path", "sort", "shown", "meta"] };
			const world = await cacheWorld([{ ...link("w", "old", "p/"), meta: { n: 1 } }], spec);
			const base = world.cache.interned;
			// The old row's note at a version the code cannot read: its read-back throws after the new row's interned.
			await world.store.read(
				(executor) => executor.run(`UPDATE "${world.cache.table}" SET "meta$v" = 5 WHERE thing = 'old'`),
				context,
			);
			const failing = () =>
				commit(world, {
					write: (tx) => {
						tx.put(link("new-w", "new-thing", "new-path/"));
						tx.update({ workspace: "w", thing: "old" }, { sort: 2 });
					},
				});
			await expect(failing()).rejects.toThrow("newer");
			expect([world.cache.size, world.feeds.length, world.cache.interned]).toEqual([1, 0, base]);
			const first = commit(world, { write: (tx) => tx.put(link("w2", "b", "q/")) });
			const grouped = failing();
			const [stored, outcome] = await Promise.allSettled([first, grouped]);
			expect([stored.status, outcome.status]).toEqual(["fulfilled", "rejected"]);
			// w2, b and q/ are the first commit's; nothing of the failed one stays.
			expect([world.cache.size, world.feeds.length, world.cache.interned]).toEqual([2, 1, base + 3]);
		},
	);

	it("a record that gains or loses a field is a change: one holding undefined, one named like a prototype's", async () => {
		const key = { workspace: "w", thing: "a" };
		for (const extra of [{ mark: undefined }, { constructor: "atelier" }]) {
			// The note itself is not in the record: only the extra field tells a noted link from another.
			const spec = {
				...SPEC,
				map: ({ workspace, thing, path, sort, shown, note }: { readonly [column: string]: unknown }) => ({
					workspace,
					thing,
					path,
					sort,
					shown,
					...(note === undefined ? {} : extra),
				}),
			};
			const world = await cacheWorld([link("w", "a", "p/")], spec);
			await commit(world, { write: (tx) => tx.update(key, { note: "n" }) });
			const [field] = Object.keys(extra);
			expect([Object.hasOwn(world.cache.get(key)!, field!), world.feeds.length]).toEqual([true, 1]);
			await commit(world, { write: (tx) => tx.update(key, { note: undefined }) });
			expect([Object.hasOwn(world.cache.get(key)!, field!), world.feeds.length]).toEqual([false, 2]);
			await expectExact(world);
		}
	});

	it("a record that does not keep an index field's value refuses its commit, holding nothing it interned", async () => {
		const spec = {
			...SPEC,
			map: (row: { readonly [column: string]: unknown }) => (row.thing === "bad" ? { ...row, path: "x/" } : row),
		};
		const world = await cacheWorld([], spec);
		const outcome = commit(world, {
			write: (tx) => {
				tx.put(link("w", "good", "pi/g/"));
				tx.put(link("w", "bad", "pi/b/"));
			},
		});
		await expect(outcome).rejects.toThrow('map\'s record holds "x/" in "path", the row "pi/b/"');
		expect([world.cache.size, world.cache.interned, world.feeds.length]).toEqual([0, 0, 0]);
		await commit(world, { write: (tx) => tx.put(link("w", "good", "pi/g/")) });
		await expectExact(world);
	});

	it("a map that changes the row it is handed is refused by the stored value, not the changed one", async () => {
		const spec = {
			...SPEC,
			map: (row: { readonly [column: string]: unknown }) => ({
				...Object.assign(row, { path: (row.path as string).toUpperCase() }),
			}),
		};
		const world = await cacheWorld([], spec);
		await expect(commit(world, { write: (tx) => tx.put(link("w", "a", "p/")) })).rejects.toThrow(
			'holds "P/" in "path", the row "p/"',
		);
		expect([world.cache.size, world.cache.interned, world.feeds.length]).toEqual([0, 0, 0]);
	});

	it("a record whose fields cannot be written is refused, holding nothing: 32 commits, nothing interned", async () => {
		const world = await cacheWorld([], { ...SPEC, map: (row) => Object.freeze({ ...row }) });
		for (let at = 0; at < 32; at++) {
			await expect(commit(world, { write: (tx) => tx.put(link(`w${at}`, "a", "p/")) })).rejects.toThrow(
				'map\'s record does not let its field "workspace" be written',
			);
		}
		expect([world.cache.size, world.feeds.length, world.cache.interned]).toEqual([0, 0, 0]);
		// A record whose later field alone cannot be written: the earlier ones it interned are let go of too.
		const late = await cacheWorld([], {
			...SPEC,
			map: (row) => Object.defineProperty({ ...row }, "thing", { value: row.thing, writable: false }),
		});
		for (let at = 0; at < 32; at++) {
			await expect(commit(late, { write: (tx) => tx.put(link(`w${at}`, "a", "p/")) })).rejects.toThrow(
				'does not let its field "thing" be written',
			);
		}
		expect([late.cache.size, late.feeds.length, late.cache.interned]).toEqual([0, 0, 0]);
	});

	it("a refused commit adopts nothing and holds nothing it interned", async () => {
		const world = await cacheWorld();
		expect(
			await rejection(commit(world, { write: (tx) => tx.put(link("w9", "z", "pi/z/")), refuse: true })),
		).toBeInstanceOf(Refused);
		expect(world.cache.size).toBe(0);
		expect(world.cache.interned).toBe(0);
		expect(world.feeds).toEqual([]);
	});
});

describe("cost", () => {
	it("a keyed write costs its statement, one read-back and the metadata; a bulk one its key selection too", async () => {
		const { context: counting, counts } = await metered();
		const world = await cacheWorld([link("w1", "a", "pi/a/", 1), link("w1", "b", "pi/b/", 1)]);
		await commit(world, { write: (tx) => tx.update({ workspace: "w1", thing: "a" }, { sort: 2 }) }, counting);
		expect(counts()["chord.store.statements"]).toBe(3);
		await commit(
			world,
			{ write: (tx) => tx.updateWhere((row: LinkRefs) => eq(row.workspace, "w1"), { sort: 3 }) },
			counting,
		);
		// The selection, the update, one read-back of both keys, the metadata.
		expect(counts()["chord.store.statements"]).toBe(3 + 4);
		expect(counts()["chord.cache.read_back"]).toBe(3);
	});

	it("reads 300 changed keys back by one statement", async () => {
		const rows = Array.from({ length: 300 }, (_, at) => link("w1", `t${at}`, "pi/a/", at));
		const world = await cacheWorld(rows);
		const { context: counting, counts } = await metered();
		await commit(
			world,
			{ write: (tx) => tx.updateWhere((row: LinkRefs) => eq(row.workspace, "w1"), { sort: 0 }) },
			counting,
		);
		// The selection, the update, the read-back, the metadata.
		expect(counts()["chord.store.statements"]).toBe(4);
		expect(counts()["chord.cache.read_back"]).toBe(300);
		await expectExact(world);
	});

	it.skipIf(!COUNTS_COMPILES)("prepares the read-back once, whatever the count of keys", async () => {
		const rows = Array.from({ length: 300 }, (_, at) => link("w1", `t${at}`, "pi/a/", at));
		const { store, compiles } = await compileCountingStore();
		const world = await cacheWorld(rows, SPEC, store);
		const below = (sort: number, shown: boolean) => (tx: TableChanges) =>
			tx.updateWhere((row: LinkRefs) => lt(row.sort, sort), { shown });
		const touch =
			(...things: string[]) =>
			(tx: TableChanges) => {
				for (const thing of things) tx.update({ workspace: "w1", thing }, { shown: false });
			};
		await commit(world, { write: below(300, false) });
		await commit(world, { write: touch("t1") });
		const compiled = compiles();
		// Counts of keys no read-back had before, through the same statements: 211, 37, and a keyed commit's two.
		await commit(world, { write: below(211, true) });
		await commit(world, { write: below(37, false) });
		await commit(world, { write: touch("t2", "t3") });
		expect(compiles()).toBe(compiled);
		await expectExact(world);
	});

	it("makes a row key of several columns once per change: a new key's only", async () => {
		const rows = Array.from({ length: 300 }, (_, at) => link("w1", `t${at}`, "pi/a/", at));
		const world = await cacheWorld(rows);
		const lookups = vi.spyOn(world.cache, "keyOfParams");
		const made = vi.spyOn(world.cache, "keyOfRow");
		await commit(world, {
			write: (tx) => {
				tx.updateWhere((row: LinkRefs) => eq(row.workspace, "w1"), { sort: -1 });
				tx.put(link("w1", "fresh", "pi/a/"));
			},
		});
		// Each changed key looked up once; the 300 held keys are their own row keys, only the new key is made.
		expect(lookups).toHaveBeenCalledTimes(301);
		expect(made.mock.calls.map(([row]) => row.thing)).toEqual(["fresh"]);
		await expectExact(world);
	});
});

/**
 * How long 150 random rounds may take, each checked against SQL and a fresh load: 1 s alone, more than vitest's 5 s
 * default under the load of a full gates run (ERNDL-1380's); a bound against a hang, not a measurement.
 */
const RANDOM_ROUNDS = { timeout: 30_000 };

describe("where", () => {
	it("a row leaving the where leaves the cache, its indexes, ordered indexes and interned values; one entering it enters", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/", 1), link("w1", "b", "pi/b/", 2)], SHOWN);
		const commits: unknown[] = [];
		world.cache.commits.start(unreported);
		world.cache.commits.listen((commit) =>
			commits.push(commit.changes(world.cache).map(({ before, after }) => [before?.thing, after?.thing])),
		);
		const interned = world.cache.interned;
		await commit(world, { write: (tx) => tx.update({ workspace: "w1", thing: "a" }, { shown: false }) });
		expect(world.cache.get({ workspace: "w1", thing: "a" })).toBeUndefined();
		expect(things(world.cache.index("here").get("w1"))).toEqual(["b"]);
		expect(things(world.cache.ordered("sorted").rows("w1"))).toEqual(["b"]);
		expect(things(world.cache.index("under").get("pi/"))).toEqual(["b"]);
		// "a" and its own prefix "pi/a/" are let go of.
		expect(world.cache.interned).toBe(interned - 2);
		await commit(world, { write: (tx) => tx.update({ workspace: "w1", thing: "a" }, { shown: true }) });
		expect(things(world.cache.ordered("sorted").rows("w1"))).toEqual(["a", "b"]);
		expect(world.cache.interned).toBe(interned);
		// The table feed and the commit feed tell a removal, then an insert.
		const told = world.feeds.map((changes) => changes.map(({ before, after }) => [before?.thing, after?.thing]));
		expect(told).toEqual([[["a", undefined]], [[undefined, "a"]]]);
		expect(commits).toEqual(told);
		await expectExact(world);
	});

	it("a row outside the where both before and after is no change; a put of one outside adds nothing", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/", 1, false)], SHOWN);
		const { context: counting, counts } = await metered();
		await commit(world, { write: (tx) => tx.update({ workspace: "w1", thing: "a" }, { sort: 2 }) }, counting);
		await commit(world, { write: (tx) => tx.put(link("w1", "b", "pi/b/", 1, false)) }, counting);
		// Both read back (the row is read whatever its flag), neither held nor told.
		expect(counts()["chord.cache.read_back"]).toBe(2);
		expect([world.cache.size, world.cache.interned, world.feeds.length]).toEqual([0, 0, 0]);
		await expectExact(world);
	});

	it("an updateWhere of 10,000 rows leaving the where at once: one read-back, every interned value let go of, the rows collected", async () => {
		const rows = Array.from({ length: 10_000 }, (_, at) =>
			link(`w${at % 10}`, `t${at}`, `pi/w${at % 10}/t${at}/`, at),
		);
		const world = await cacheWorld([link("kept", "k", "pi/kept/")], SHOWN);
		await commit(world, {
			write: (tx) => {
				for (const row of rows) tx.put(row);
			},
		});
		const base = world.cache.interned;
		const held = new WeakRef(world.cache.get({ workspace: "w3", thing: "t3" })!);
		const { context: counting, counts } = await metered();
		await commit(
			world,
			{ write: (tx) => tx.updateWhere((row: LinkRefs) => prefix(row.path, "pi/w"), { shown: false }) },
			counting,
		);
		// The selection, the update, one read-back of the 10,000 keys, the metadata.
		expect(counts()["chord.store.statements"]).toBe(4);
		expect(counts()["chord.cache.read_back"]).toBe(10_000);
		expect(world.cache.size).toBe(1);
		// Left: "kept", "k" and the prefixes "pi/" and "pi/kept/".
		expect(world.cache.interned).toBe(4);
		expect(base).toBeGreaterThan(20_000);
		world.feeds.length = 0;
		await expectCollected(held);
		await expectExact(world);
	});

	it("a bulk write assigning no where column selects only the kept rows: an updateWhere reads back the kept keys, a deleteWhere of hidden rows none", async () => {
		const rows = Array.from({ length: 20 }, (_, at) => link("w1", `t${at}`, "pi/a/", at, at < 5));
		const world = await cacheWorld(rows, SHOWN);
		const { context: counting, counts } = await metered();
		await commit(
			world,
			{ write: (tx) => tx.updateWhere((row: LinkRefs) => eq(row.workspace, "w1"), { sort: 0 }) },
			counting,
		);
		expect(counts()["chord.cache.read_back"]).toBe(5);
		await commit(world, { write: (tx) => tx.deleteWhere((row: LinkRefs) => gt(row.thing, "t5")) }, counting);
		// The five shown rows are t0-t4: the delete's rows are hidden ones, none read back.
		expect(counts()["chord.cache.read_back"]).toBe(5);
		await expectExact(world);
	});

	it("a bulk write assigning a where column selects every row its condition matches: hidden rows enter", async () => {
		const rows = Array.from({ length: 10 }, (_, at) => link("w1", `t${at}`, "pi/a/", at, false));
		const world = await cacheWorld(rows, SHOWN);
		await commit(world, {
			write: (tx) => tx.updateWhere((row: LinkRefs) => eq(row.workspace, "w1"), { shown: true }),
		});
		expect(world.cache.size).toBe(10);
		await expectExact(world);
	});

	it("a narrowed key selection searches by the write's own condition, never by the where's column", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/")], SHOWN);
		const all = vi.spyOn(Step.prototype, "all");
		try {
			await commit(world, {
				write: (tx) => tx.updateWhere((row: LinkRefs) => prefix(row.path, "pi/"), { sort: 1 }),
			});
			const [sql, ...params] = all.mock.calls.find(([text]) => text.startsWith('SELECT "workspace"'))!;
			const plan = await world.store.read(
				(executor) => executor.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...params),
				context,
			);
			expect(plan.map(({ detail }) => detail)).toEqual([
				expect.stringMatching(/USING (COVERING )?INDEX \S+:by_path/),
			]);
		} finally {
			all.mockRestore();
		}
	});

	it("in a group, a later step's check finds a row an earlier step took out of the where absent, also in its rows; a refused step changes nothing", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/", 1)], SHOWN);
		const seen: unknown[] = [];
		const first = commit(world, { write: (tx) => tx.update({ workspace: "w1", thing: "a" }, { shown: false }) });
		const second = commit(world, {
			check: (read) => {
				const view = read(world.cache);
				seen.push(view.get({ workspace: "w1", thing: "a" }), [...view.rows()].length);
			},
			write: (tx) => tx.put(link("w1", "b", "pi/b/")),
		});
		await Promise.all([first, second]);
		expect(seen).toEqual([undefined, 0]);
		const refused = commit(world, {
			write: (tx) => tx.update({ workspace: "w1", thing: "b" }, { shown: false }),
			refuse: true,
		});
		await expect(refused).rejects.toThrow(Refused);
		expect(things(world.cache.index("here").get("w1"))).toEqual(["b"]);
		await expectExact(world);
	});
});

describe("exactness", () => {
	for (const [what, spec] of [
		["rows", SPEC],
		["the owner's records", MAPPED],
		["the shown rows", SHOWN],
		["the owner's records of the shown rows", MAPPED_SHOWN],
	] as const) {
		const name = `after random keyed and bulk writes, refusals and groups, every read equals the SQL read (${what})`;
		it(name, RANDOM_ROUNDS, async () => {
			const world = await cacheWorld([], spec);
			// xorshift32: integers throughout, so every bit a draw takes varies.
			let seed = 0x9e3779b9;
			const random = (n: number) => {
				seed ^= seed << 13;
				seed ^= seed >>> 17;
				seed ^= seed << 5;
				return (seed >>> 0) % n;
			};
			const paths = ["pi/", "pi/a/", "pi/a/s/", "pi/b/", "pi/\u{1f600}/", "pi/\uffff/"];
			const randomLink = (): Link => ({
				...link(`w${random(3)}`, `t${random(6)}`, paths[random(paths.length)]!, random(4), random(2) === 0),
				...(random(3) === 0 ? { note: "n" } : {}),
			});
			let groups = 0;
			let refusals = 0;
			for (let round = 0; round < 150; round++) {
				const commits: { readonly refused: boolean; readonly outcome: Promise<number> }[] = [];
				const size = random(4) + 1;
				// The commits of a round are queued at once: one group in the store's queue.
				if (size > 1) groups++;
				for (let each = size; each > 0; each--) {
					const kind = random(8);
					const refused = kind === 0;
					const outcome = commit(world, {
						...(refused ? { refuse: true as const } : {}),
						write: (tx) => {
							// Refused at the end of its step (in a group: the group rolls back, its commits run alone).
							if (kind === 0) tx.put(randomLink());
							else if (kind === 1) tx.deleteWhere((row: LinkRefs) => eq(row.workspace, `w${random(3)}`));
							else if (kind === 2) {
								const from = paths[random(paths.length)]!;
								tx.updateWhere(
									(row: LinkRefs) => prefix(row.path, from),
									(row: LinkRefs) => ({ path: replacePrefix(row.path, from, "pi/b/") }),
								);
							} else if (kind === 3) tx.delete({ workspace: `w${random(3)}`, thing: `t${random(6)}` });
							else if (kind === 4)
								tx.update({ workspace: `w${random(3)}`, thing: `t${random(6)}` }, { shown: random(2) === 0 });
							else if (kind === 5)
								tx.update({ workspace: `w${random(3)}`, thing: `t${random(6)}` }, { sort: random(5) });
							else {
								tx.put(randomLink());
								tx.put(randomLink());
							}
						},
					});
					commits.push({ refused, outcome });
				}
				const settled = await Promise.allSettled(commits.map(({ outcome }) => outcome));
				for (const [at, result] of settled.entries()) {
					// Only the refusing commits are refused, and with their own error.
					expect(result.status === "rejected" ? result.reason : undefined).toEqual(
						commits[at]!.refused ? expect.any(Refused) : undefined,
					);
					if (result.status === "rejected") refusals++;
				}
				await expectExact(world);
			}
			expect(groups).toBeGreaterThan(50);
			expect(refusals).toBeGreaterThan(10);
		});
	}
});
