// The benches' memory readings (`performance.md`, "How to measure"), every one in bytes: a process's USS from `/proc`,
// read once it settled (a server's, a session worker's), and the bytes the JavaScript heap allocates per call of a
// function. And the session worker's budget, in MiB as memory metrics record it.

import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { GCProfiler, getHeapStatistics } from "node:v8";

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

/** The USS of `pid` in bytes: `Private_Clean + Private_Dirty` of `/proc/<pid>/smaps_rollup` (which counts in KiB). */
export async function uss(pid: number): Promise<number> {
	const rollup = await readFile(`/proc/${pid}/smaps_rollup`, "utf8");
	const kib = (field: string) => Number(new RegExp(`^${field}:\\s+(\\d+)`, "m").exec(rollup)?.[1] ?? 0);
	return (kib("Private_Clean") + kib("Private_Dirty")) * 1024;
}

/**
 * The bytes the JavaScript heap allocated per call over `calls` calls of `fn`: what every collection meanwhile freed
 * plus what the heap grew by. A first measurement is thrown away: the first in a process also counts the profiler's
 * first use and `fn`'s feedback vectors and inline caches (round 1's review on p3 read 210 bytes per call over 100
 * calls of a call allocating nothing, then 6). Counts the synchronous JS heap only: off-heap bytes (a `Buffer`'s or an
 * `ArrayBuffer`'s contents) and allocations the optimizer removes are not counted. Give 10,000 calls or more, so the
 * measurement's own few hundred bytes and an optimizing compile of `fn` spread thin.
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
