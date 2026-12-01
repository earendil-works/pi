// Tests of cached tables in the commit step (ERNDL-1354, design §10 "Cached tables"): a keyed write names its key, a
// bulk write the keys of its condition, each read back by key after the writes (the database evaluates expressions);
// an update of no cached column is no change; a group's later step reads its earlier steps' changes; a refused step
// replayed alone adopts only its own; adoption is commit by commit; and after random writes, refusals and groups,
// every cached read equals the SQL read of the same key or entry.

import { describe, expect, it } from "vitest";
import { add, concat, eq, gt, lt, prefix, replacePrefix } from "../../src/store/expression.ts";
import { metered, rejection } from "../support.ts";
import { cacheWorld, commit, expectExact, type Link, type LinkRefs, link, Refused } from "./cache-world.ts";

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
		expect(world.feeds.at(-1)!.changes.map(({ key, after }) => [key, after?.sort])).toEqual([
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
		expect(counts()["chord.cache.read_back"]).toBe(0);
		expect(world.feeds).toEqual([]);
	});
});

describe("group commit", () => {
	it("a later step reads an earlier step's change as its row before; adoption is commit by commit", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/", 1)]);
		const first = commit(world, { write: (tx) => tx.put(link("w1", "a", "pi/a/", 2)) });
		const second = commit(world, { write: (tx) => tx.put(link("w1", "a", "pi/a/", 3)) });
		await Promise.all([first, second]);
		expect(world.feeds.map(({ changes }) => changes.map(({ before, after }) => [before?.sort, after?.sort]))).toEqual(
			[[[1, 2]], [[2, 3]]],
		);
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
		// w1; a, b, d; their paths: "c" and "pi/c/" were let go of with the refused step.
		expect(world.cache.interned).toBe(7);
		await expectExact(world);
		// The rolled-back group's read-backs hold nothing: with every row gone, nothing is interned.
		await commit(world, { write: (tx) => tx.deleteWhere((row: LinkRefs) => eq(row.workspace, "w1")) });
		expect(world.cache.interned).toBe(0);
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
		// The selection, the update, two read-backs, the metadata.
		expect(counts()["chord.store.statements"]).toBe(3 + 5);
		expect(counts()["chord.cache.read_back"]).toBe(3);
	});
});

describe("exactness", () => {
	it("after random keyed and bulk writes, refusals and groups, every read equals the SQL read", async () => {
		const world = await cacheWorld();
		let seed = 7;
		const random = (n: number) => {
			seed = (seed * 1103515245 + 12345) % 2 ** 31;
			return seed % n;
		};
		const paths = ["pi/", "pi/a/", "pi/a/s/", "pi/b/", "pi/\u{1f600}/", "pi/\uffff/"];
		const randomLink = (): Link => ({
			...link(`w${random(3)}`, `t${random(6)}`, paths[random(paths.length)]!, random(4), random(2) === 0),
			...(random(3) === 0 ? { note: "n" } : {}),
		});
		for (let round = 0; round < 40; round++) {
			const commits: Promise<number>[] = [];
			for (let each = random(4) + 1; each > 0; each--) {
				const kind = random(7);
				commits.push(
					commit(world, {
						...(kind === 0 ? { refuse: true as const } : {}),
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
							else {
								tx.put(randomLink());
								tx.put(randomLink());
							}
						},
					}),
				);
			}
			await Promise.allSettled(commits);
			await expectExact(world);
		}
	});
});
