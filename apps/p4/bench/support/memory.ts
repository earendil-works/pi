// The benches' memory readings (`performance.md`, "How to measure"), every one in bytes: a process's USS from `/proc`,
// read once it settled (a session worker's; a server's after a full garbage collection, through the bench's `gc`
// plugin), and the bytes the JavaScript heap allocates per call of a function. And the session worker's budget and the
// server's threshold, in MiB as memory metrics record them.

import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { GCProfiler, getHeapStatistics } from "node:v8";
import { askServer } from "../../src/local-socket.ts";
import type { Threshold } from "./result.ts";

/** `performance.md`'s budget: no session worker's USS above 55 MiB, in any phase. */
export const WORKER_BUDGET_MIB = 55;

/** How long the USS must stay within `SETTLED_BYTES` to count as settled. */
const SETTLED_MS = 4000;

/** How far the USS may move over `SETTLED_MS` and still count as settled: 0.25 MiB. */
const SETTLED_BYTES = 256 * 1024;

/** How long `settled` waits at most. */
const SETTLED_LIMIT_MS = 40_000;

/** The USS of `pid` in bytes once it settled: it moved less than 0.25 MiB over 4 s, or 40 s passed. */
export async function settled(pid: number): Promise<number> {
	const deadline = Date.now() + SETTLED_LIMIT_MS;
	let last = await uss(pid);
	for (;;) {
		await sleep(SETTLED_MS);
		const now = await uss(pid);
		if (Math.abs(now - last) < SETTLED_BYTES || Date.now() > deadline) return now;
		last = now;
	}
}

/** The settled USS of each of `pids` in bytes, read at the same time. */
export function settledAll(pids: readonly number[]): Promise<number[]> {
	return Promise.all(pids.map((pid) => settled(pid)));
}

/**
 * The bench plugin a server whose USS is read must load (copied into its Pi's user root): its command `bench.gc` runs
 * one full, memory-reducing garbage collection in the server.
 */
export const GC_PLUGIN = fileURLToPath(new URL("../plugins/gc/", import.meta.url));

/** A server's memory once it ran a full collection: its settled USS and what its V8 heap and external memory hold. */
export type ServerMemory = { readonly uss: number; readonly heap: number };

/**
 * The memory in bytes of the server `pid` on the data directory `dataDir` once it ran a full, memory-reducing
 * collection (`GC_PLUGIN`): its USS read as `settled` reads, and V8's `heapUsed` plus `external` right after the
 * collection. Left to V8's memory reducer, the same server read about 65 or about 95 MiB after the runner's rollouts,
 * as the reducer had run or not (its V8 heap 22 or 51 MiB).
 */
export async function settledServer(dataDir: string, pid: number): Promise<ServerMemory> {
	const reply = await askServer(dataDir, { kind: "command", name: "bench.gc" }, 60_000);
	if (reply.kind !== "answered" || reply.answer.kind !== "answer") throw new Error(`bench: ${JSON.stringify(reply)}`);
	// The answer of the bench's own `gc` plugin.
	const { heapUsed, external } = reply.answer.value as { heapUsed: number; external: number };
	return { uss: await settled(pid), heap: heapUsed + external };
}

/**
 * The threshold of a server's heap after a full collection (V8's `heapUsed` plus `external`): 2 MiB, the deciding row
 * for growth in JavaScript and V8: after a collection the same server read 31.6 to 32.3 MiB over 12 runs on two
 * checkouts (the skeleton's, 2026-11-30), the runner's after its rollouts 32.0 to 32.2 MiB over 5.
 */
export const SERVER_HEAP_THRESHOLD: Threshold = { kind: "absolute", amount: 2 };

/**
 * The threshold of a server's settled USS, even after a full collection: glibc arena retention, measured +5 to +10 MiB,
 * independent of side and order (12 runs of the skeleton's server on two checkouts, 2026-11-30: its `[heap]` mapping
 * 19.6 or 24.6 to 30.0 MiB, the V8 heap 22 MiB in all; with the workers' `--managed-zone-memory` and 8 s reducer delay
 * as well, 4 runs of 12 still 25.6 to 28.7 MiB). 12 MiB lets the row catch a native leak beyond that noise; the heap
 * row catches the finer growth.
 */
export const SERVER_USS_THRESHOLD: Threshold = { kind: "absolute", amount: 12 };

/** The USS of `pid` in bytes: `Private_Clean + Private_Dirty` of `/proc/<pid>/smaps_rollup` (which counts in KiB). */
export async function uss(pid: number): Promise<number> {
	const rollup = await readFile(`/proc/${pid}/smaps_rollup`, "utf8");
	const kib = (field: string) => Number(new RegExp(`^${field}:\\s+(\\d+)`, "m").exec(rollup)?.[1] ?? 0);
	return (kib("Private_Clean") + kib("Private_Dirty")) * 1024;
}

/**
 * The bytes the JavaScript heap allocated per call over `calls` calls of `fn`: what every collection meanwhile freed
 * plus what the heap grew by. A first measurement is thrown away: the first in a process also counts the profiler's
 * first use and `fn`'s feedback vectors and inline caches (measured on p3: 210 bytes per call over 100 calls of a call
 * allocating nothing, then 6). Counts the synchronous JS heap only: off-heap bytes (a `Buffer`'s or an
 * `ArrayBuffer`'s contents) and allocations the optimizer removes are not counted. Give 10,000 calls or more, so the
 * measurement's own few hundred bytes and an optimizing compile of `fn` spread thin. One reading can still be off by
 * tens of bytes per call either way (a collection whose accounting straddles the window), which is why `allocated`
 * records the median of 5 readings (3 in a quick run).
 */
export function allocatedPerCall(fn: () => void, calls: number): number {
	measureAllocation(fn, calls);
	return measureAllocation(fn, calls);
}

/** One measurement of `allocatedPerCall`. */
function measureAllocation(fn: () => void, calls: number): number {
	const profiler = new GCProfiler();
	profiler.start();
	const before = getHeapStatistics().used_heap_size;
	for (let call = 0; call < calls; call++) fn();
	const after = getHeapStatistics().used_heap_size;
	const freed = profiler
		.stop()
		.statistics.reduce(
			(sum, gc) => sum + gc.beforeGC.heapStatistics.usedHeapSize - gc.afterGC.heapStatistics.usedHeapSize,
			0,
		);
	return (freed + after - before) / calls;
}
