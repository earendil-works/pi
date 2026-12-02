// Tests of a cached table's indexes (ERNDL-1354, design §10 "Cached tables"): the two forms and their options, a
// `byPrefix` row filed under every `/`-ending prefix with its own value, sibling paths apart, `where` keeping rows in
// and out as their own columns change; declarations over the row's own cached columns only (no function, no uncached
// or unindexable column, a table index to mirror); and each index's SQL read using the index it mirrors (plan tests,
// no temporary B-tree for an ordered one; also under a cache's `where`, ERNDL-1390, its terms searching no index of
// their own), its prefix range ending at the next code point (supplementary-plane text);
// one-row entries (ERNDL-1380) held as a one-row map, a `Map` from the second row and one row again, and what each
// form costs per row.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { byEq, byPrefix } from "../../src/contracts/index.ts";
import { TableCache } from "../../src/store/cache.ts";
import { CommitFeed } from "../../src/store/cache-commit.ts";
import { mirroredIndex, OneRow, prefixesOf } from "../../src/store/cache-index.ts";
import { Interner } from "../../src/store/interner.ts";
import { cacheWorld, commit, expectExact, heapPerRow, Links, link, MAPPED, SHOWN, SPEC } from "./cache-world.ts";

describe("forms", () => {
	it("byEq takes its columns and, last, its options; byPrefix its column and options", () => {
		expect(byEq("a", "b")).toMatchObject({ kind: "eq", columns: ["a", "b"], where: undefined });
		expect(byEq("a", { where: { b: true } })).toMatchObject({ columns: ["a"], where: { b: true } });
		expect(byPrefix("path", { where: { b: 1 } })).toMatchObject({ kind: "prefix", column: "path", where: { b: 1 } });
	});

	it("a path is under each of its `/`-ending prefixes and its own value", () => {
		expect(prefixesOf("pi/a/s/")).toEqual(["pi/", "pi/a/", "pi/a/s/"]);
		expect(prefixesOf("pi/a/s")).toEqual(["pi/", "pi/a/", "pi/a/s"]);
		expect(prefixesOf("")).toEqual([""]);
	});
});

describe("filing", () => {
	it("byEq on one and on two columns", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/"), link("w1", "b", "pi/b/"), link("w2", "a", "pi/a/")]);
		expect([...world.cache.index("here").get("w1").values()].map((row) => row.thing).sort()).toEqual(["a", "b"]);
		expect([...world.cache.index("pair").get("w2", "a").values()]).toEqual([
			world.cache.get({ workspace: "w2", thing: "a" }),
		]);
		// A text value no row holds has no entry (no interned number to key it by).
		expect(world.cache.index("pair").get("w9", "a").size).toBe(0);
		await expectExact(world);
	});

	it("byPrefix: three levels, the own value included, sibling paths apart", async () => {
		const world = await cacheWorld([
			link("w", "a", "pi/a/"),
			link("w", "s", "pi/a/s/"),
			link("w", "b", "pi/ab/"),
			link("w", "x", "pi/a/s/x"),
		]);
		const under = (prefix: string) =>
			[...world.cache.index("under").get(prefix).values()].map((row) => row.thing).sort();
		expect(under("pi/")).toEqual(["a", "b", "s", "x"]);
		expect(under("pi/a/")).toEqual(["a", "s", "x"]);
		expect(under("pi/a/s/")).toEqual(["s", "x"]);
		expect(under("pi/a/s/x")).toEqual(["x"]);
		expect(under("pi/ab/")).toEqual(["b"]);
		await expectExact(world);
	});

	it("a path with a supplementary-plane character against the range's upper bound", async () => {
		const world = await cacheWorld([
			link("w", "smile", "pi/\u{1f600}/"),
			link("w", "next", "pi/\u{1f601}/"),
			link("w", "high", "pi/\uffff/"),
		]);
		expect([...world.cache.index("under").get("pi/\u{1f600}/").values()].map((row) => row.thing)).toEqual(["smile"]);
		const { params } = world.cache.index("under").statement(["pi/\u{1f600}/"]);
		expect(params).toEqual(["pi/\u{1f600}/", "pi/\u{1f600}0"]);
		await expectExact(world);
	});

	it("byPrefix within equality: a row under each prefix of its path, apart from other values of the eq columns", async () => {
		// The rail's case: members by path and party; Ann's entry holds Ann's rows only.
		const world = await cacheWorld([
			link("ann", "x", "home/a/"),
			link("bob", "y", "home/b/"),
			link("ann", "z", "home/b/c/"),
		]);
		const under = (prefix: string, party: string) =>
			[...world.cache.index("underIn").get(prefix, party).values()].map((row) => row.thing).sort();
		expect(under("home/", "ann")).toEqual(["x", "z"]);
		expect(under("home/", "bob")).toEqual(["y"]);
		expect(under("home/b/", "ann")).toEqual(["z"]);
		expect(under("home/", "nobody")).toEqual([]);
		expect(under("away/", "ann")).toEqual([]);
		await expectExact(world);
	});

	it("a change of no column an index reads keeps the row in its place: its entries' order stays", async () => {
		const world = await cacheWorld([link("w", "a", "pi/a/"), link("w", "b", "pi/b/"), link("w", "c", "pi/c/")]);
		const order = () => [
			...world.cache.index("here").get("w").keys(),
			...world.cache.index("under").get("pi/").keys(),
		];
		const before = order();
		await commit(world, { write: (tx) => tx.update({ workspace: "w", thing: "a" }, { note: "x", sort: 7 }) });
		expect(order()).toEqual(before);
		expect(world.cache.index("here").get("w").get(before[0]!)).toMatchObject({ note: "x", sort: 7 });
	});

	it("a prefix entry holds its prefix in the owner's interner while it exists", async () => {
		const world = await cacheWorld([link("w", "a", "pi/a/s/")]);
		// w, a, and the prefixes pi/, pi/a/, pi/a/s/ (the path itself one of them).
		expect(world.cache.interned).toBe(5);
		await commit(world, { write: (tx) => tx.delete({ workspace: "w", thing: "a" }) });
		expect(world.cache.interned).toBe(0);
	});

	it("where: a row enters and leaves as its own filtered column changes", async () => {
		const world = await cacheWorld([link("w", "a", "pi/a/", 0, false)]);
		expect(world.cache.index("shownUnder").get("pi/").size).toBe(0);
		await commit(world, { write: (tx) => tx.update({ workspace: "w", thing: "a" }, { shown: true }) });
		expect(world.cache.index("shownUnder").get("pi/a/").size).toBe(1);
		await commit(world, { write: (tx) => tx.update({ workspace: "w", thing: "a" }, { shown: false }) });
		expect(world.cache.index("shownUnder").size).toBe(0);
		await expectExact(world);
	});
});

describe("one-row entries", () => {
	it("an entry of one row is a one-row map; a second row makes it a Map, a removal one row again, the last none", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/")]);
		const byThing = world.cache.index("byThing");
		const one = byThing.get("a");
		expect(one).toBeInstanceOf(OneRow);
		const [key] = one.keys();
		const row = world.cache.get({ workspace: "w1", thing: "a" });
		expect([one.size, one.get(key!), one.has(key!), one.get("other"), one.has("other")]).toEqual([
			1,
			row,
			true,
			undefined,
			false,
		]);
		expect([...one]).toEqual([[key, row]]);
		expect([...one.entries()]).toEqual([[key, row]]);
		expect([...one.values()]).toEqual([row]);
		const told: unknown[] = [];
		const receiver = {};
		one.forEach(function (this: unknown, value, at, map) {
			told.push(this, value, at, map);
		}, receiver);
		expect(told).toEqual([receiver, row, key, one]);
		await commit(world, { write: (tx) => tx.put(link("w2", "a", "pi/b/")) });
		const two = byThing.get("a");
		expect(two).toBeInstanceOf(Map);
		expect([...two.values()].map((each) => each.workspace).sort()).toEqual(["w1", "w2"]);
		await commit(world, { write: (tx) => tx.delete({ workspace: "w1", thing: "a" }) });
		const left = byThing.get("a");
		expect(left).toBeInstanceOf(OneRow);
		expect([...left.values()].map((each) => each.workspace)).toEqual(["w2"]);
		await expectExact(world);
		await commit(world, { write: (tx) => tx.delete({ workspace: "w2", thing: "a" }) });
		expect(byThing.get("a").size).toBe(0);
		expect(byThing.size).toBe(0);
		await expectExact(world);
	});

	it("a change that keeps a one-row entry's row in it replaces the row in place", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/", 1)]);
		const one = world.cache.index("byThing").get("a");
		await commit(world, { write: (tx) => tx.update({ workspace: "w1", thing: "a" }, { sort: 2 }) });
		expect(world.cache.index("byThing").get("a")).toBe(one);
		expect([...one.values()].map((row) => row.sort)).toEqual([2]);
	});

	it("prefix entries within equality grow and shrink the same, each holding its prefix while it exists", async () => {
		const world = await cacheWorld([link("w", "a", "pi/a/")]);
		const underIn = world.cache.index("underIn");
		expect(underIn.get("pi/a/", "w")).toBeInstanceOf(OneRow);
		await commit(world, { write: (tx) => tx.put(link("w", "b", "pi/a/")) });
		expect(underIn.get("pi/a/", "w")).toBeInstanceOf(Map);
		await commit(world, { write: (tx) => tx.delete({ workspace: "w", thing: "a" }) });
		expect(underIn.get("pi/a/", "w")).toBeInstanceOf(OneRow);
		await expectExact(world);
		await commit(world, { write: (tx) => tx.delete({ workspace: "w", thing: "b" }) });
		expect(world.cache.interned).toBe(0);
	});
});

describe("declarations", () => {
	const refusals: [string, object, string][] = [
		[
			"a column the cache does not hold",
			{ columns: ["workspace", "thing"], indexes: { x: byEq("path") } },
			'column "path" is not cached',
		],
		["a function", { indexes: { x: (row: { path: string }) => row.path } }, "expected byEq(...) or byPrefix(...)"],
		["an opt(...) column", { indexes: { x: byEq("note") } }, 'column "note" is not a non-opt'],
		[
			"a prefix over an int() column",
			{ indexes: { x: byPrefix("sort") } },
			'byPrefix\'s column "sort" is not a str()',
		],
		[
			"a where over an uncached column",
			{ indexes: { x: byEq("thing", { where: { meta: 1 } }) } },
			'column "meta" is not cached',
		],
		[
			"a where value of another type",
			{ indexes: { x: byEq("thing", { where: { shown: 1 } }) } },
			"is not a bool value",
		],
		["no table index to mirror", { indexes: { x: byEq("sort") } }, "no table index starts with sort"],
		["a byEq of no column", { indexes: { x: byEq() } }, "byEq needs a column"],
		[
			"a prefix within equality no table index serves",
			{ indexes: { x: byPrefix("path", { eq: ["thing"] }) } },
			"no table index starts with thing, then path",
		],
		[
			"a prefix column among its eq columns",
			{ indexes: { x: byPrefix("path", { eq: ["path"] }) } },
			"also an eq column",
		],
		[
			"an ordered index no table index serves in order",
			{ ordered: { x: { by: byEq("thing"), order: ["sort"] } } },
			"no table index starts with thing, then sort, workspace",
		],
		[
			"an ordered index with another direction",
			{ ordered: { x: { by: byEq("workspace"), order: ["sort"], direction: "up" } } },
			'direction "asc" or "desc"',
		],
		["the key not cached", { columns: ["workspace", "path"] }, 'the key column "thing" is not cached'],
		["an int column interned", { intern: ["sort"] }, 'intern: column "sort" is not a str() column'],
		[
			"an uncached column interned",
			{ columns: ["workspace", "thing"], intern: ["path"] },
			'column "path" is not cached',
		],
		["a map that is no function", { map: "row" }, "map is a function from a row to its record"],
	];

	for (const [what, spec, message] of refusals) {
		it(`refuses ${what}`, () => {
			expect(
				() =>
					new TableCache(Links, "app.store:links", spec as never, new Interner(), new CommitFeed(), "app.store"),
			).toThrow(message);
		});
	}

	it("mirrors the primary key or a declared index whose leading columns are the form's, in any order", () => {
		expect(mirroredIndex(Links, ["thing", "workspace"], [])).toBe("primary key");
		expect(mirroredIndex(Links, ["thing"], [])).toBe("by_thing");
		expect(mirroredIndex(Links, ["workspace"], ["sort", "thing"])).toBe("by_sort");
		expect(mirroredIndex(Links, ["workspace"], ["path"])).toBe("in_path");
		expect(mirroredIndex(Links, ["workspace"], ["shown"])).toBeUndefined();
	});
});

describe("stored form", () => {
	it("an index's own str where is compared in its stored form, as its SQL read binds it, with and without a cache's", async () => {
		// A label cut by UTF-16 code units: its lone surrogate is stored (and bound) as U+FFFD.
		const segment = "north\u{1F684}".slice(0, 6);
		const counts: number[][] = [];
		for (const where of [undefined, { shown: true }]) {
			const world = await cacheWorld([link("w", "a", segment, 1)], {
				...(where === undefined ? {} : { where }),
				indexes: { hits: byEq("workspace", { where: { path: segment } }) },
			});
			const index = world.cache.index("hits");
			const { sql, params } = index.statement(["w"]);
			const rows = await world.store.read((executor) => executor.all(sql, ...params), context);
			counts.push([world.cache.size, rows.length, index.get("w").size]);
		}
		expect(counts).toEqual([
			[1, 1, 1],
			[1, 1, 1],
		]);
	});
});

describe("plans", () => {
	/** What SQLite's planner does with `statement`. */
	async function plan(world: Awaited<ReturnType<typeof cacheWorld>>, statement: { sql: string; params: unknown[] }) {
		const rows = await world.store.read(
			(executor) =>
				executor.all<{ readonly detail: string }>(
					`EXPLAIN QUERY PLAN ${statement.sql}`,
					...(statement.params as never[]),
				),
			context,
		);
		return rows.map(({ detail }) => detail).join("; ");
	}

	/** The plan's text for the index `mirrors` names. */
	const using = (mirrors: string) =>
		mirrors === "primary key" ? "USING PRIMARY KEY" : `USING INDEX app.store:links:${mirrors}`;

	/** The caches the plans are checked for: of rows, and of records over the columns `map` reads. */
	const specs = [
		["rows", SPEC],
		["records", MAPPED],
		["records of fewer columns", { ...MAPPED, columns: ["workspace", "thing", "path", "sort", "shown"] }],
		// The cache's `where` adds its terms to every read; the table's index of it (by_shown) is not taken for them.
		["the shown rows", SHOWN],
	] as const;

	it.each(specs)("every index's SQL read uses the index it mirrors (%s)", async (_, spec) => {
		const world = await cacheWorld([], spec);
		for (const [name, values] of [
			["here", ["w"]],
			["pair", ["w", "t"]],
			["byThing", ["t"]],
			["under", ["pi/"]],
			["under", ["pi/x"]],
			["shownUnder", ["pi/"]],
			["underIn", ["pi/", "w"]],
		] as const) {
			const index = world.cache.index(name);
			expect(await plan(world, index.statement(values)), name).toContain(using(index.mirrors));
		}
	});

	it.each(specs)(
		"an ordered index's SQL read is served in order: its index, no temporary B-tree, both directions (%s)",
		async (_, spec) => {
			const world = await cacheWorld([], spec);
			for (const name of ["sorted", "newest"]) {
				const ordered = world.cache.ordered(name);
				const planned = await plan(world, ordered.statement(["w"]));
				expect(planned).toContain(using(ordered.mirrors));
				expect(planned).not.toContain("TEMP B-TREE");
			}
		},
	);
});

/**
 * How long reading 20,000 rows' heap after settled collections may take: 1.6 s alone, more than vitest's 5 s default
 * under the load of a full gates run (ERNDL-1380's); a bound against a hang, not a measurement.
 */
const SETTLED_HEAP = { timeout: 30_000 };

describe("memory", () => {
	it("an entry of one row costs a small one-row map, an entry of two a Map shared by both", SETTLED_HEAP, async () => {
		const rows = Array.from({ length: 20_000 }, (_, at) => link("w", `t${at}`, "p/"));
		const pairs = rows.map((row, at) => ({ ...row, workspace: `w${at & 1}`, thing: `t${at >> 1}` }));
		// The things are the key's, interned without the index too: what is measured is the index's entries.
		const index = { indexes: { byThing: byEq("thing") } };
		for (const [stored, most] of [
			[rows, 120],
			[pairs, 135],
		] as const) {
			const world = await cacheWorld(stored, {});
			const entries = (await heapPerRow(world, index)) - (await heapPerRow(world, {}));
			// Bounds, not measurements (`test/bench/cache.ts` measures through heavy.sh bench, `benchmarks.md`).
			expect(entries).toBeLessThan(most);
		}
	});
});
