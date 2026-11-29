// A facade over a store's named queries (decision "A facade re-exposes a reference's named queries", ERNDL-1290): N
// reader objects, each with `self.liveQuery` of its own arguments (one person's id), reading the store's `ofIds`
// directly, through a facade (`People`, `persons: store.persons`) or through a facade over the facade (`chain`).
// - per read: the time to get N readers live (each opens its read and runs it once), per reader;
// - per change: one commit renaming every reader's person, the time until the last reader's watch has it (median of
//   the warm writes after a cold one), and the server's counted query runs per write;
// - retained memory per reader: (H_N − H_0) / N, H_k the settled heap with k readers live and watched (H_0: the store,
//   the facades and the persons only).
// Run by hand from packages/chord (not in CI), through heavy.sh:
//   node --conditions=source --expose-gc test/bench/query-facade.ts <direct|facade|chain> [n] [writes]
import { performance } from "node:perf_hooks";
import type { TelemetrySpan } from "@earendil-works/pi-telemetry";
import { BACKGROUND_CONTEXT, withTelemetry } from "../../src/context/index.ts";
import { arr, bool, local, method, obj, queries, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet, type Self } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, inArray, openStore, query, sqliteBackend } from "../../src/store/index.ts";

const [via = "direct", nArg = "1000", writesArg = "21"] = process.argv.slice(2);
const N = Number(nArg);
const WRITES = Number(writesArg);

// ---- Counting telemetry: query runs, summed ----
let runs = 0;
const metrics = {
	counter: (name: string) => ({
		add: (value: number) => {
			if (name === "chord.query.runs") runs += value;
		},
	}),
	upDownCounter: () => ({ add: () => {} }),
	histogram: () => ({ record: () => {} }),
};
const span = {
	metrics,
	startSpan: (_options: unknown, callback: (span: unknown) => unknown) =>
		new Promise((resolve) => resolve(callback(span))),
	addLink: () => {},
	addEvent: () => {},
	setAttributes: () => {},
	setStatus: () => {},
} as unknown as TelemetrySpan;
const context = withTelemetry(span, BACKGROUND_CONTEXT);

// ---- The model ----
const Person = obj({ id: str(), name: str() });
const OfIds = obj({ ids: arr(str()) });
const Rows = defineTable("bench.person-rows", { version: 1, columns: { id: str(), name: str() }, key: ["id"] });
const Store = local("bench.person-store", {
	version: 1,
	params: {},
	members: {
		persons: queries(Person, { ofIds: OfIds, all: obj({}) }),
		renameAll: method(str()),
	},
});
const People = local("bench.people", {
	version: 1,
	params: {},
	members: { persons: queries(Person, { ofIds: OfIds }) },
});
const Directory = local("bench.directory", {
	version: 1,
	params: {},
	members: { persons: queries(Person, { ofIds: OfIds }) },
});
const Reader = local("bench.reader", {
	version: 1,
	params: { id: str() },
	members: { names: obj({ rows: arr(Person), more: bool() }) },
});

/** The `ofIds` query a reader reads, by the bench's mode. */
function ofIds(self: Self) {
	if (via === "direct") return self.get(Store, {}).persons.ofIds;
	if (via === "facade") return self.get(People, {}).persons.ofIds;
	return self.get(Directory, {}).persons.ofIds;
}

const facet = defineFacet((h) => {
	h.serve(Store, (_params, self) => {
		const table = self.table(Rows);
		return {
			persons: self.queries(
				table,
				{ map: (row) => ({ id: row.id, name: row.name }) },
				{
					// The key's index: an `inArray` of keys ordered by the key.
					ofIds: ({ ids }: { ids: string[] }) =>
						query(Rows)
							.where((r) => inArray(r.id, ids))
							.orderBy((r) => r.id),
					all: (_args: Record<string, never>) => query(Rows).orderBy((r) => r.id),
				},
			),
			renameAll: async (suffix, ctx) => {
				await self.tx(async (tx) => {
					for (let i = 0; i < N; i++) tx.put(table, { id: `p${i}`, name: `person ${i} ${suffix}` });
				}, ctx);
				return null;
			},
		};
	});
	if (via !== "direct") h.serve(People, (_params, self) => ({ persons: self.get(Store, {}).persons }));
	if (via === "chain") h.serve(Directory, (_params, self) => ({ persons: self.get(People, {}).persons }));
	h.serve(Reader, ({ id }, self) => ({ names: self.liveQuery(ofIds(self), { ids: [id] }, { first: 1 }) }));
});

// ---- Run ----
const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, telemetry: span, onError: (error) => console.error(error) });
await host.load([{ name: "@bench/query-facade", facet }], context);
const persons = await host.get(Store, {}, context);
await persons.renameAll("seed", context);
if (via !== "direct") await host.get(via === "facade" ? People : Directory, {}, context);

/** The heap after collections, in bytes. */
async function settledHeap(): Promise<number> {
	for (let round = 0; round < 4; round++) {
		globalThis.gc?.();
		await new Promise((resolve) => setImmediate(resolve));
	}
	return process.memoryUsage().heapUsed;
}

// Every reader watches its value; `want` is the suffix the next write must show.
let want = "seed";
let pending = 0;
let seenAll: () => void = () => {};
const seen = new Array<boolean>(N).fill(true);
let last = 0;
const held: unknown[] = [];

const heapNone = await settledHeap();
const openStarted = performance.now();
for (let i = 0; i < N; i++) {
	const reader = await host.get(Reader, { id: `p${i}` }, context);
	held.push(reader);
	const watch = await reader.names.watch(context);
	watch.start(async (call) => {
		if (call.kind !== "value" || seen[i]) return;
		if (!call.value.rows[0]?.name.endsWith(want)) return;
		seen[i] = true;
		last = performance.now();
		if (--pending === 0) seenAll();
	});
}
const openMs = performance.now() - openStarted;
const heapAll = await settledHeap();

const results: { total: number; runs: number }[] = [];
for (let w = 0; w < WRITES; w++) {
	want = `w${w}`;
	seen.fill(false);
	pending = N;
	const all = new Promise<void>((resolve) => {
		seenAll = resolve;
	});
	const runsBefore = runs;
	const started = performance.now();
	await persons.renameAll(want, context);
	await all;
	results.push({ total: last - started, runs: runs - runsBefore });
}
const cold = results.shift()!;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
const totals = results.map((result) => result.total);
console.log(
	JSON.stringify({
		via,
		n: N,
		writes: results.length,
		perReadUs: +((openMs / N) * 1000).toFixed(1),
		changeColdMs: +cold.total.toFixed(2),
		changeMedianMs: +median(totals).toFixed(2),
		changeMinMs: +Math.min(...totals).toFixed(2),
		changeMaxMs: +Math.max(...totals).toFixed(2),
		runsPerWrite: median(results.map((result) => result.runs)),
		heapPerReaderKiB: +((heapAll - heapNone) / N / 1024).toFixed(2),
	}),
);
await host.close(BACKGROUND_CONTEXT);
await store.close(BACKGROUND_CONTEXT);
process.exit(0);
