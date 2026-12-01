// Benchmark of cached tables (ERNDL-1354, design §10 "Cached tables"): a links table of the things layer's shape (UUID
// ids for workspaces and things, a path, a sort, a kind) with `rows` rows, cached with the indexes the access model
// declares (by workspace, by thing, under a path, ordered by sort per workspace). Measured:
// - `activation`: the cache's load of every row (ms) and the heap it holds per row (bytes, interned);
// - `update`: one `updateWhere` changing `batch` rows (their sort): the whole commit per row (µs), and the counters
//   `chord.cache.read_back` and `chord.cache.bytes_moved` (the targets are per part: `parts` and `costs` below,
//   `benchmarks.md`);
// - `keyed`: single keyed updates, one commit each (µs per commit);
// - `entries` (ERNDL-1380): the heap an index takes per row, over `rows` rows whose entries hold one row each and over
//   `rows` rows whose entries hold two (an index by row of a marks table keyed by row and mark), less the same cache
//   with no index (the key's text interned in both: what is left is the index's entries);
// - `whole` and `records` (ERNDL-1380): a workspaces table of the World's shape (`rows / 4` rows: 50 people's homes, 10
//   projects each, the rest sessions under them; UUID ids, paths of ids, millisecond timestamps, a JSON summary)
//   cached whole with the World's four indexes (`whole`), and as the owner's records through `map` (`records`: the
//   sidebar's fields, seconds, interned enums and people): the heap per row of each. `records` needs `map`: on code
//   without it, pass `entries,whole` (there `map` is no key of a spec, and the section would cache whole rows).
// - `parts` (ERNDL-1382): the links row's heap part by part, each spec loaded alone and adding one part to the one
//   before: the key's columns, the other columns, a byEq index of shared entries (`here`), one of one-row entries
//   (`byThing`), a prefix index (`under`), an ordered index (`inOrder`);
// - `costs` (ERNDL-1382): an `updateWhere` of a workspace's `batch` rows timed without a cache (the whole uncached
//   commit), with the cache but no ordered index, and with the bench's spec, each on workspaces no round touched
//   before; keeping the cache current per row (the key selection, the read-back, the overlay's recording, adoption) is
//   the second's median less the first's, and the ordered index's share the third's less the second's, amortized over
//   this workload's moves (per slot moved: over `chord.cache.bytes_moved` / 8): both derived from the medians. It needs
//   `rows` a multiple of `batch` (whole workspaces) and at least 9 workspaces (3 variants of 2 warm rounds and 1).
// Medians (min and max) of 50 rounds after 5 warm ones (`costs`: the workspaces shared out, after 2 warm ones each);
// six GCs 20 ms apart before each heap reading. Run through heavy.sh bench (the daily run on main), by hand from
// packages/chord:
//   node --conditions=source --experimental-strip-types --expose-gc test/bench/cache.ts [rows] [batch] [extra]
// `extra` is a comma list of the sections to run besides the first three: entries, whole, records, parts, costs
// (default: all). The first line names the commit measured and whether `src` is unchanged from it.
import { execSync } from "node:child_process";
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { BACKGROUND_CONTEXT as context, withTelemetry } from "../../src/context/index.ts";
import { bool, byEq, byPrefix, int, local, method, obj, opt, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import {
	type CacheSpec,
	type Store as ChordStore,
	defineTable,
	eq,
	json,
	openStore,
	sqliteBackend,
} from "../../src/store/index.ts";

const rowCount = Number(process.argv[2] ?? 200_000);
const batchSize = Number(process.argv[3] ?? 1000);
const extra = new Set((process.argv[4] ?? "entries,whole,records,parts,costs").split(","));
const head = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
const source = execSync("git status --porcelain -- src", { encoding: "utf8" }).trim() === "" ? "clean" : "CHANGED";
console.log(
	`commit ${head} (src ${source}); node ${process.version}; rows ${rowCount}, batch ${batchSize}, extra ${[...extra].join(",")}`,
);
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

/** The warm rounds of each `costs` variant, on workspaces of their own. */
const COST_WARM = 2;

/**
 * The scored rounds of each `costs` variant: the workspaces shared out among its three variants. Each round's figure
 * is a workspace's time over `batch`, so the section needs whole workspaces of `batch` rows and a round to score.
 */
const costRounds = Math.floor(workspaces.length / 3) - COST_WARM;
if (extra.has("costs") && (rowCount % batchSize !== 0 || costRounds < 1)) {
	throw new Error(
		`costs: needs rows a multiple of batch (whole workspaces) and at least ${3 * (COST_WARM + 1)} workspaces; ${rowCount} rows, batch ${batchSize}`,
	);
}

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

/**
 * The heap per row of `rows` an activation holds: a host on `on` loading `served`, activated by `activate`, measured,
 * then closed.
 */
async function heapPerRow(
	on: ChordStore,
	served: ReturnType<typeof defineFacet>,
	activate: (host: ReturnType<typeof createHost>) => Promise<unknown>,
	rows: number,
): Promise<number> {
	const base = await heap();
	const measured = createHost({ store: on, onError: console.error });
	await measured.load([{ name: "bench", facet: served }], context);
	await activate(measured);
	const held = (await heap()) - base;
	await measured.close(context);
	return held / rows;
}

if (extra.has("entries")) {
	// Marks keyed by row and mark: an index by row has one-row entries in `one`, two-row entries in `two`.
	const columns = { row: str(), mark: str() };
	const One = defineTable("bench.one", { version: 1, columns, key: ["row", "mark"] });
	const Two = defineTable("bench.two", { version: 1, columns, key: ["row", "mark"] });
	const Marks = local("bench.marks", {
		version: 1,
		params: {},
		members: { fill: method(obj({ from: int(), count: int() })) },
	});
	/** What the next activation caches: nothing (the filler), or one table with the index by row or without. */
	let cachedMarks: { readonly table: "one" | "two"; readonly indexed: boolean } | undefined;
	const marksFacet = defineFacet((h) => {
		h.serve(Marks, (_, self) => {
			const [one, two] = [self.table(One), self.table(Two)];
			if (cachedMarks !== undefined) {
				const spec = cachedMarks.indexed ? { indexes: { byRow: byEq("row") } } : {};
				self.cache(cachedMarks.table === "one" ? one : two, spec);
			}
			return {
				fill: async ({ from, count }, ctx) => {
					await self.tx(async (tx) => {
						for (let at = from; at < from + count; at++) {
							tx.put(one, { row: things[at]!, mark: "pinned" });
							tx.put(two, { row: things[at >> 1]!, mark: at % 2 === 0 ? "pinned" : "read" });
						}
					}, ctx);
					return null;
				},
			};
		});
	});
	const marksStore = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
	const marksFiller = createHost({ store: marksStore, onError: console.error });
	await marksFiller.load([{ name: "bench", facet: marksFacet }], context);
	const filling = await marksFiller.get(Marks, {}, context);
	for (let from = 0; from < rowCount; from += 10_000) {
		await filling.fill({ from, count: Math.min(10_000, rowCount - from) }, context);
	}
	await marksFiller.close(context);
	for (const table of ["one", "two"] as const) {
		const per = async (indexed: boolean) => {
			cachedMarks = { table, indexed };
			return heapPerRow(marksStore, marksFacet, (on) => on.get(Marks, {}, context), rowCount);
		};
		const without = await per(false);
		const withIndex = await per(true);
		const form = table === "one" ? "one row each" : "two rows each";
		const index = `${(withIndex - without).toFixed(0)} bytes per row for the index`;
		console.log(`entries (${form}): ${index} (${without.toFixed(0)} without it, ${withIndex.toFixed(0)} with it)`);
	}
	await marksStore.close(context);
}

if (extra.has("whole") || extra.has("records")) {
	// The World's workspaces (ERNDL-1379's prototype): every column held, its four indexes; 50 homes of 10 projects.
	const Workspaces = defineTable("bench.workspaces", {
		version: 1,
		columns: {
			workspace: str(),
			kind: str(),
			name: str(),
			parent: str(),
			pathText: str(),
			showsThings: bool(),
			showsPeople: bool(),
			madeBy: str(),
			madeAt: int(),
			touchedAt: int(),
			attention: str(),
			order: int(),
			summary: json(obj({ turns: int(), answeredAt: opt(int()) }), { version: 1 }),
			summaryVersion: int(),
		},
		key: ["workspace"],
		indexes: {
			by_parent: ["parent"],
			by_parent_kind: ["parent", "kind"],
			by_path: ["pathText"],
			by_kind_path: ["kind", "pathText"],
		},
	});
	const indexes = {
		children: byEq("parent"),
		childrenOf: byEq("parent", "kind"),
		under: byPrefix("pathText"),
		underOf: byPrefix("pathText", { eq: ["kind"] }),
	};
	const whole: CacheSpec<NonNullable<(typeof Workspaces)["~columns"]>> = {
		columns: [
			"workspace",
			"kind",
			"name",
			"parent",
			"pathText",
			"showsThings",
			"showsPeople",
			"madeBy",
			"madeAt",
			"touchedAt",
			"attention",
			"order",
			"summary",
			"summaryVersion",
		],
		indexes,
	};
	const World = local("bench.world", {
		version: 1,
		params: {},
		members: { fill: method(obj({ from: int(), count: int() })) },
	});
	const records = Math.max(1, Math.floor(rowCount / 4));
	const people = Array.from({ length: 50 }, () => crypto.randomUUID());
	const projects = Array.from({ length: 500 }, (_, at) => ({ id: crypto.randomUUID(), home: people[at % 50]! }));
	const ATTENTION = ["none", "working", "needs-you", "failed"];
	/** The workspace at `at`: the 50 homes, then their 500 projects, then sessions spread over the projects. */
	const workspaceAt = (at: number) => {
		const base = { showsThings: true, showsPeople: true, madeAt: 1_764_000_000_000 + at, order: at };
		const summary = { turns: at % 40, ...(at % 3 === 0 ? { answeredAt: 1_764_600_000_000 + at } : {}) };
		const common = { ...base, touchedAt: 1_764_500_000_000 + at * 7, summary, summaryVersion: 1 };
		if (at < 50) {
			const home = people[at]!;
			const row = { workspace: home, kind: "things.home", name: `Home ${at}`, parent: "", pathText: `pi/${home}/` };
			return { ...common, ...row, madeBy: `person/${home}`, attention: "none" };
		}
		if (at < 550) {
			const { id, home } = projects[at - 50]!;
			const row = { workspace: id, kind: "things.project", name: `Project ${at}`, parent: home };
			return { ...common, ...row, pathText: `pi/${home}/${id}/`, madeBy: `person/${home}`, attention: "none" };
		}
		const { id, home } = projects[at % 500]!;
		const session = things[at]!;
		const row = { workspace: session, kind: "coding.session", name: `Session ${at}`, parent: id };
		const attention = ATTENTION[at % 4]!;
		return { ...common, ...row, pathText: `pi/${home}/${id}/${session}`, madeBy: `person/${home}`, attention };
	};
	/** What the next activation caches: nothing (the filler), every column, or the owner's records. */
	let cachedWorld: "none" | "whole" | "records" = "none";
	const worldFacet = defineFacet((h) => {
		h.serve(World, (_, self) => {
			const cached = cachedWorld;
			const workspaces = self.table(Workspaces);
			if (cached === "whole") self.cache(workspaces, whole);
			if (cached === "records") {
				self.cache(workspaces, {
					columns: ["workspace", "kind", "parent", "pathText", "madeBy", "touchedAt", "attention", "summary"],
					map: (row) => ({
						workspace: row.workspace,
						kind: row.kind,
						parent: row.parent,
						pathText: row.pathText,
						madeBy: row.madeBy,
						attention: row.attention,
						touched: Math.floor(row.touchedAt / 1000),
						turns: row.summary.turns,
					}),
					intern: ["kind", "madeBy", "attention"],
					indexes,
				});
			}
			return {
				fill: async ({ from, count }, ctx) => {
					await self.tx(async (tx) => {
						for (let at = from; at < from + count; at++) tx.put(workspaces, workspaceAt(at));
					}, ctx);
					return null;
				},
			};
		});
	});
	const worldStore = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
	const worldFiller = createHost({ store: worldStore, onError: console.error });
	await worldFiller.load([{ name: "bench", facet: worldFacet }], context);
	const filling = await worldFiller.get(World, {}, context);
	for (let from = 0; from < records; from += 10_000) {
		await filling.fill({ from, count: Math.min(10_000, records - from) }, context);
	}
	await worldFiller.close(context);
	for (const cached of (["whole", "records"] as const).filter((each) => extra.has(each))) {
		cachedWorld = cached;
		const per = await heapPerRow(worldStore, worldFacet, (on) => on.get(World, {}, context), records);
		console.log(`records (${records} workspaces, ${cached}): ${per.toFixed(0)} bytes per row`);
	}
	await worldStore.close(context);
}

/** The columns of the `parts` and `costs` sections' links: `Links`' columns. */
const PART_COLUMNS = { workspace: str(), thing: str(), of: str(), path: str(), sort: int() };

/** The links of the `parts` and `costs` sections: `Links`' shape in a store of their own, cached as `cachedAs` says. */
const PartLinks = defineTable("bench.parts", {
	version: 1,
	columns: PART_COLUMNS,
	key: ["workspace", "thing"],
	indexes: { by_thing: ["thing"], by_path: ["path"], by_sort: ["workspace", "sort"] },
});

const Parts = local("bench.parts", {
	version: 1,
	params: {},
	members: {
		fill: method(obj({ from: int(), count: int() })),
		shift: method(obj({ workspace: str(), by: int() })),
	},
});

const INDEXES = { here: byEq("workspace"), byThing: byEq("thing"), under: byPrefix("path") } as const;
const ORDERED = { inOrder: { by: byEq("workspace"), order: ["sort"] } } as const;

/** The spec the next activation of `Parts` caches with; `undefined`: no cache. */
let cachedAs: CacheSpec<typeof PART_COLUMNS> | undefined;

const partsFacet = defineFacet((h) => {
	h.serve(Parts, (_, self) => {
		const links = self.table(PartLinks);
		if (cachedAs !== undefined) self.cache(links, cachedAs);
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
		};
	});
});

if (extra.has("parts") || extra.has("costs")) {
	const partsStore = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
	cachedAs = undefined;
	const partsFiller = createHost({ store: partsStore, onError: console.error });
	await partsFiller.load([{ name: "bench", facet: partsFacet }], context);
	const filling = await partsFiller.get(Parts, {}, context);
	for (let from = 0; from < rowCount; from += 10_000) {
		await filling.fill({ from, count: Math.min(10_000, rowCount - from) }, context);
	}
	await partsFiller.close(context);

	if (extra.has("parts")) {
		console.log(`parts: heap per links row, each spec adding one part (${rowCount} rows)`);
		let before = 0;
		for (const [what, spec] of [
			["the key's columns (workspace, thing)", { columns: ["workspace", "thing"] }],
			["+ the other columns (of, path, sort)", {}],
			[`+ a byEq index of shared entries (here: ${batchSize} rows each)`, { indexes: { here: INDEXES.here } }],
			["+ a byEq index of one-row entries (byThing)", { indexes: { here: INDEXES.here, byThing: INDEXES.byThing } }],
			["+ a prefix index (under: two shared entries a row)", { indexes: INDEXES }],
			["+ an ordered index (inOrder: the bench's spec)", { indexes: INDEXES, ordered: ORDERED }],
		] as const) {
			cachedAs = spec;
			const per = await heapPerRow(partsStore, partsFacet, (on) => on.get(Parts, {}, context), rowCount);
			const added = before === 0 ? "" : ` (${per - before >= 0 ? "+" : ""}${(per - before).toFixed(0)})`;
			console.log(`  ${what}: ${per.toFixed(0)} B${added}`);
			before = per;
		}
	}

	if (extra.has("costs")) {
		const variants = [
			["no cache (the whole uncached commit)", undefined],
			["the cache without its ordered index", { indexes: INDEXES }],
			["the bench's spec", { indexes: INDEXES, ordered: ORDERED }],
		] as const;
		console.log(
			`costs: updateWhere of a workspace's ${batchSize} rows, µs per row, ${costRounds} rounds after ${COST_WARM} each`,
		);
		let next = 0;
		const medians: number[] = [];
		const movedBytes: number[] = [];
		for (const [what, spec] of variants) {
			cachedAs = spec;
			const meter = new InMemoryTelemetryContext();
			const metered = withTelemetry(await meter.startSpan({ name: "costs" }, (span) => span), context);
			const timed = createHost({ store: partsStore, telemetry: meter, onError: console.error });
			await timed.load([{ name: "bench", facet: partsFacet }], metered);
			const parts = await timed.get(Parts, {}, metered);
			const perRow: number[] = [];
			let moved = 0;
			for (let round = 0; round < COST_WARM + costRounds; round++) {
				const workspace = workspaces[next]!;
				const before = round < COST_WARM ? 0 : bytesMoved(meter);
				const at = performance.now();
				await parts.shift({ workspace, by: next++ }, metered);
				if (round < COST_WARM) continue;
				perRow.push(((performance.now() - at) * 1000) / batchSize);
				moved += bytesMoved(meter) - before;
			}
			const sorted = [...perRow].sort((a, b) => a - b);
			medians.push(sorted[Math.floor(sorted.length / 2)]!);
			movedBytes.push(moved);
			console.log(`  ${what}: ${summary(perRow)}`);
			await timed.close(context);
		}
		const [none, unordered, ordered] = medians as [number, number, number];
		// Only the ordered index moves slots: the third variant's.
		const slotsPerRow = movedBytes[2]! / 8 / (costRounds * batchSize);
		console.log(
			`  keeping the cache current (derived: key selection, read-back, the overlay's recording, adoption): ${(unordered - none).toFixed(2)} µs a row`,
		);
		const share = ordered - unordered;
		const perSlot = slotsPerRow === 0 ? "" : `, ${((1000 * share) / slotsPerRow).toFixed(2)} ns a slot moved`;
		console.log(
			`  the ordered index's share (derived, amortized over this workload's moves): ${share.toFixed(2)} µs a row; ${slotsPerRow.toFixed(0)} slots moved a row${perSlot}`,
		);
	}
	await partsStore.close(context);
}

/** The bytes the ordered indexes moved so far, as the meter's `chord.cache.bytes_moved` counts them. */
function bytesMoved(meter: InMemoryTelemetryContext): number {
	let bytes = 0;
	for (const { name, value } of meter.getMetrics()) if (name === "chord.cache.bytes_moved") bytes += value;
	return bytes;
}
