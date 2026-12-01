// Benchmark of cached tables (ERNDL-1354, design §10 "Cached tables"): a links table of the things layer's shape (UUID
// ids for workspaces and things, a path, a sort, a kind) with `rows` rows, cached with the indexes the access model
// declares (by workspace, by thing, under a path, ordered by sort per workspace). Measured:
// - `activation`: the cache's load of every row (ms) and the heap it holds per row (bytes, interned; target 300);
// - `update`: one `updateWhere` changing `batch` rows (their sort): the step's key selection, read-back and the
//   adoption, per row (µs; target 5), and the counters `chord.cache.read_back` and `chord.cache.bytes_moved`;
// - `keyed`: single keyed updates, one commit each (µs per commit).
// Medians (min and max) of 50 rounds after 5 warm ones; six GCs 20 ms apart before each heap reading. Run through
// heavy.sh bench (the daily run on main), by hand from packages/chord:
//   node --conditions=source --experimental-strip-types --expose-gc test/bench/cache.ts [rows] [batch]
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { BACKGROUND_CONTEXT as context, withTelemetry } from "../../src/context/index.ts";
import { byEq, byPrefix, int, local, method, obj, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, eq, openStore, sqliteBackend } from "../../src/store/index.ts";

const rowCount = Number(process.argv[2] ?? 200_000);
const batchSize = Number(process.argv[3] ?? 1000);
const ROUNDS = 50;
const WARM = 5;

const Links = defineTable("bench.links", {
	version: 1,
	columns: { workspace: str(), thing: str(), of: str(), path: str(), sort: int() },
	key: ["workspace", "thing"],
	indexes: { by_thing: ["thing"], by_path: ["path"], by_sort: ["workspace", "sort"] },
});

const Store = local("bench.links", {
	version: 1,
	params: {},
	members: {
		fill: method(obj({ from: int(), count: int() })),
		shift: method(obj({ workspace: str(), by: int() })),
		touch: method(obj({ workspace: str(), thing: str(), sort: int() })),
		size: method(undefined, int()),
	},
});

/** The workspaces the rows are spread over (each holding `batchSize` rows), and every row's thing. */
const workspaces = Array.from({ length: Math.max(1, Math.ceil(rowCount / batchSize)) }, () => crypto.randomUUID());
const things = Array.from({ length: rowCount }, () => crypto.randomUUID());

const facet = defineFacet((h) => {
	h.serve(Store, (_, self) => {
		const links = self.table(Links);
		const cache = self.cache(links, {
			indexes: { here: byEq("workspace"), byThing: byEq("thing"), under: byPrefix("path") },
			ordered: { inOrder: { by: byEq("workspace"), order: ["sort"] } },
		});
		return {
			fill: async ({ from, count }, ctx) => {
				await self.tx(async (tx) => {
					for (let at = from; at < from + count; at++) {
						const workspace = workspaces[at % workspaces.length]!;
						tx.put(links, {
							workspace,
							thing: things[at]!,
							of: "notes.notes",
							path: `pi/${workspace}/`,
							sort: at,
						});
					}
				}, ctx);
				return null;
			},
			shift: async ({ workspace, by }, ctx) => {
				await self.tx(async (tx) => tx.updateWhere(links, (l) => eq(l.workspace, workspace), { sort: by }), ctx);
				return null;
			},
			touch: async ({ workspace, thing, sort }, ctx) => {
				await self.tx(async (tx) => tx.update(links, { workspace, thing }, { sort }), ctx);
				return null;
			},
			size: async () => cache.size,
		};
	});
});

/** The heap in use after six GCs 20 ms apart. */
async function heap(): Promise<number> {
	const gc = (globalThis as { gc?: () => void }).gc!;
	for (let round = 0; round < 6; round++) {
		gc();
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	return process.memoryUsage().heapUsed;
}

/** The median, min and max of `values`. */
function summary(values: readonly number[]): string {
	const sorted = [...values].sort((a, b) => a - b);
	const median = sorted[Math.floor(sorted.length / 2)]!;
	return `${median.toFixed(2)} (${sorted[0]!.toFixed(2)}..${sorted.at(-1)!.toFixed(2)})`;
}

const db = await openNodeSqliteDatabase(":memory:");
const store = await openStore(sqliteBackend(db), context);
const filler = createHost({ store, onError: console.error });
await filler.load([{ name: "bench", facet }], context);
const fill = await filler.get(Store, {}, context);
for (let from = 0; from < rowCount; from += 10_000)
	await fill.fill({ from, count: Math.min(10_000, rowCount - from) }, context);
await filler.close(context);

// Activation: a fresh host loads the cache of every row.
const before = await heap();
const telemetry = new InMemoryTelemetryContext();
const span = await telemetry.startSpan({ name: "bench" }, (span) => span);
const counting = withTelemetry(span, context);
const started = performance.now();
const host = createHost({ store, telemetry, onError: console.error });
await host.load([{ name: "bench", facet }], counting);
const links = await host.get(Store, {}, counting);
const loaded = performance.now() - started;
const held = (await heap()) - before;
console.log(`activation: ${rowCount} rows in ${loaded.toFixed(0)} ms; ${(held / rowCount).toFixed(0)} bytes per row`);

// An updateWhere of one workspace's rows: per changed row.
const perRow: number[] = [];
for (let round = 0; round < WARM + ROUNDS; round++) {
	const workspace = workspaces[round % workspaces.length]!;
	const at = performance.now();
	await links.shift({ workspace, by: round }, counting);
	const per = ((performance.now() - at) * 1000) / batchSize;
	if (round >= WARM) perRow.push(per);
}
console.log(`update: ${summary(perRow)} µs per row of a ${batchSize}-row updateWhere`);

// Single keyed updates.
const perCommit: number[] = [];
for (let round = 0; round < WARM + ROUNDS; round++) {
	const at = performance.now();
	// Row 0 is in the first workspace; each round moves it in its ordered index.
	await links.touch({ workspace: workspaces[0]!, thing: things[0]!, sort: round % 2 === 0 ? -1 : rowCount }, counting);
	if (round >= WARM) perCommit.push((performance.now() - at) * 1000);
}
console.log(`keyed: ${summary(perCommit)} µs per commit`);
const counters: Record<string, number> = {};
for (const { name, value } of telemetry.getMetrics()) counters[name] = (counters[name] ?? 0) + value;
console.log(
	`counters: read_back ${counters["chord.cache.read_back"] ?? 0}, bytes_moved ${counters["chord.cache.bytes_moved"] ?? 0}, size ${await links.size(counting)}`,
);
await host.close(context);
await store.close(context);
