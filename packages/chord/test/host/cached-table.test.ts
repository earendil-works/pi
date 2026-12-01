// Tests of `self.cache` on a host (ERNDL-1354, design §10 "Cached tables"): a cache loads every row once before its
// object goes live, a failed load fails the activation `broken`, declarations are checked (also by a reload's staging),
// a host data import or delete keeps it current, an ended attempt's cache is let go of (reads throw, it is collected),
// and a reload while held restarts the owner with its table unchanged, with an added index and with a dropped one.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { int, local, method, obj, str } from "../../src/contracts/index.ts";
import type { ChordError } from "../../src/data/index.ts";
import { defineFacet, type FacetHost, type Host, type StoreSelf } from "../../src/host/index.ts";
import type { ArchivePart } from "../../src/store/archive.ts";
import type { CachedTable } from "../../src/store/cache.ts";
import { byEq, type CachedRow } from "../../src/store/cache-index.ts";
import { host as hostColumn } from "../../src/store/host-column.ts";
import { json } from "../../src/store/json-column.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { evolveTable } from "../../src/store/table-evolve.ts";
import { expectCollected, flushed, loaded, memoryStore, metered, rejection, Session } from "../support.ts";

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

describe("declaration", () => {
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
