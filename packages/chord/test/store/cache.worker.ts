// Iterates a cached table's rows (`rows()`: on the owner's handle, on a step check's view without a group's overlay,
// and on views through an overlay) for cache.test.ts's cost guard: interpreted only (`--max-opt=0`, so what ran is
// what is counted), after warming, V8's sampling heap profiler (every allocation sampled, collected ones included)
// records iterations over 1,000 and 4,000 rows, and the worker prints the bytes allocated under each, beside a plain
// `Map`'s own `values()` (the iterator protocol's results, V8's) and a control that copies the rows first. The
// overlays: one row changed (sparse), every row updated, every row deleted (as after a bulk archive step).

import { Session } from "node:inspector/promises";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { int, str } from "../../src/contracts/index.ts";
import type { SqliteExecutor } from "../../src/sqlite/index.ts";
import { TableCache } from "../../src/store/cache.ts";
import { CommitFeed } from "../../src/store/cache-commit.ts";
import type { CachedRow } from "../../src/store/cache-index.ts";
import { CacheView, Overlay } from "../../src/store/cache-overlay.ts";
import { Interner } from "../../src/store/interner.ts";
import { defineTable } from "../../src/store/table.ts";

const Rows = defineTable("rows", { version: 1, columns: { id: str(), n: int() }, key: ["id"] });

/** A cache of `count` rows, adopted as one commit's inserts, a view of it without an overlay, and a `Map` of them. */
function filled(count: number) {
	const cache = new TableCache(Rows, "rows", {}, new Interner(), new CommitFeed(), "worker");
	const rows = Array.from({ length: count }, (_, at) => ({ id: `r${at}`, n: at }));
	cache.adopt(
		rows.map((row) => ({ key: row.id, before: undefined, after: row })),
		context,
	);
	/** A view through an overlay of a group whose earlier steps changed `changed` rows to `after` of each. */
	const through = (changed: readonly CachedRow[], after: (row: CachedRow) => CachedRow | undefined) => {
		const overlay = new Overlay({} as SqliteExecutor);
		for (const row of changed)
			overlay.record({ key: row.id as string, before: row, after: after(row) }, cache.filings);
		return new CacheView(cache, overlay, { open: true });
	};
	const updated = (row: CachedRow) => ({ ...row, n: -1 });
	return {
		cache,
		view: new CacheView(cache, undefined, { open: true }),
		sparse: through(rows.slice(0, 1), updated),
		updated: through(rows, updated),
		deleted: through(rows, () => undefined),
		map: new Map<string, CachedRow>(rows.map((row) => [row.id, row])),
	};
}

const small = filled(1000);
const big = filled(4000);

/** Sums the rows' `n` over `rows`: the walk every measured function makes. */
function sum(rows: Iterable<CachedRow>): number {
	let total = 0;
	for (const row of rows) total += row.n as number;
	return total;
}

/** The measured walks, each named for the profile (its node holds the walk's allocations), over 1,000 and 4,000 rows. */
const walks = [
	function ownSmall() {
		return sum(small.cache.rows());
	},
	function ownBig() {
		return sum(big.cache.rows());
	},
	function viewSmall() {
		return sum(small.view.rows());
	},
	function viewBig() {
		return sum(big.view.rows());
	},
	function sparseSmall() {
		return sum(small.sparse.rows());
	},
	function sparseBig() {
		return sum(big.sparse.rows());
	},
	function updatedSmall() {
		return sum(small.updated.rows());
	},
	function updatedBig() {
		return sum(big.updated.rows());
	},
	function deletedSmall() {
		return sum(small.deleted.rows());
	},
	function deletedBig() {
		return sum(big.deleted.rows());
	},
	function mapSmall() {
		return sum(small.map.values());
	},
	function mapBig() {
		return sum(big.map.values());
	},
	function copySmall() {
		return sum([...small.cache.rows()]);
	},
	function copyBig() {
		return sum([...big.cache.rows()]);
	},
];

/** Runs each walk once. */
function round(): void {
	for (const walk of walks) walk();
}

// Warmed first, so the counted calls run with their feedback in place (no first-run allocations).
for (let at = 0; at < 64; at++) round();
const profiler = new Session();
profiler.connect();
await profiler.post("HeapProfiler.startSampling", {
	samplingInterval: 1,
	includeObjectsCollectedByMinorGC: true,
	includeObjectsCollectedByMajorGC: true,
});
for (let at = 0; at < 4; at++) round();
/** A node of the sampled profile: its function, the nodes it called, and its id the samples name. */
type SampledNode = {
	readonly id: number;
	readonly callFrame: { readonly functionName: string };
	readonly children: readonly SampledNode[];
};
// The profile as V8 returns it: `@types/node`'s protocol types lack its samples and node ids.
const { profile } = (await profiler.post("HeapProfiler.stopSampling")) as unknown as {
	readonly profile: {
		readonly head: SampledNode;
		readonly samples: readonly { readonly nodeId: number; readonly size: number }[];
	};
};
profiler.disconnect();

/** The ids of the profile's nodes at or under a call of function `name`. */
function under(name: string): Set<number> {
	const ids = new Set<number>();
	const visit = (node: SampledNode, inside: boolean) => {
		const here = inside || node.callFrame.functionName === name;
		if (here) ids.add(node.id);
		for (const child of node.children) visit(child, here);
	};
	visit(profile.head, false);
	return ids;
}

/** The bytes allocated under the frame of walk `name`. */
const bytes = (name: string) => {
	const ids = under(name);
	return profile.samples.reduce((total, sample) => total + (ids.has(sample.nodeId) ? sample.size : 0), 0);
};
console.log(JSON.stringify(Object.fromEntries(walks.map(({ name }) => [name, bytes(name)]))));
