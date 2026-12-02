// Runs the commit feed's dispatch (`tellOwners`) over a commit's changed caches whose owners have no commit listener,
// for cache-commit.test.ts's cost guard: after warming it, V8's sampling heap profiler (every allocation sampled,
// collected ones included) records the quiet dispatches, and the worker prints the samples allocated under the dispatch
// and under a control that allocates one map per call (the profiler counts what ran there).

import { Session } from "node:inspector/promises";
import { str } from "../../src/contracts/index.ts";
import { TableCache } from "../../src/store/cache.ts";
import { type CacheChanges, CommitFeed, tellOwners } from "../../src/store/cache-commit.ts";
import { Interner } from "../../src/store/interner.ts";
import { defineTable } from "../../src/store/table.ts";

const Rows = defineTable("rows", { version: 1, columns: { id: str() }, key: ["id"] });

// Three caches of two owners, neither listening: what a commit changing three cached tables hands the dispatch.
const [quiet, other] = [new CommitFeed(), new CommitFeed()];
const caches = [quiet, quiet, other].map(
	(commits, at) => new TableCache(Rows, `rows${at}`, {}, new Interner(), commits, "worker"),
);
const changed = caches.map((cache) => ({ cache, changes: [{ key: "a", before: undefined, after: { id: "a" } }] }));

/** The control: the same walk, but with a map made on every call, as a dispatch that allocates on the quiet path. */
function eagerControl(commit: readonly CacheChanges[]): number {
	const owners = new Map<CommitFeed, CacheChanges[]>();
	for (let at = 0; at < commit.length; at++) if (commit[at]!.cache.commits.listening) owners.set(quiet, []);
	return owners.size;
}

// Warmed first, so the counted calls run with their feedback in place (no first-run allocations).
for (let round = 0; round < 256; round++) {
	tellOwners(changed);
	eagerControl(changed);
}
const profiler = new Session();
profiler.connect();
await profiler.post("HeapProfiler.startSampling", {
	samplingInterval: 1,
	includeObjectsCollectedByMinorGC: true,
	includeObjectsCollectedByMajorGC: true,
});
for (let round = 0; round < 32; round++) {
	tellOwners(changed);
	eagerControl(changed);
}
/** A node of the sampled profile: its function, the nodes it called, and its id the samples name. */
type SampledNode = {
	readonly id: number;
	readonly callFrame: { readonly functionName: string };
	readonly children: readonly SampledNode[];
};
// The profile as V8 returns it: `@types/node`'s protocol types lack its samples and node ids.
const { profile } = (await profiler.post("HeapProfiler.stopSampling")) as unknown as {
	readonly profile: { readonly head: SampledNode; readonly samples: readonly { readonly nodeId: number }[] };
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

const count = (name: string) => {
	const ids = under(name);
	return profile.samples.filter((sample) => ids.has(sample.nodeId)).length;
};
console.log(JSON.stringify({ dispatch: count("tellOwners"), control: count("eagerControl") }));
