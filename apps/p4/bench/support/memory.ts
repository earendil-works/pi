// The benches' memory readings (`performance.md`, "How to measure"), every one in bytes: a process's USS from `/proc`,
// read once it settled (a session worker's; a server's once V8's heap reducer had its time), and the bytes the
// JavaScript heap allocates per call of a function. And the session worker's budget and the server's threshold, in MiB
// as memory metrics record them.

import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { GCProfiler, getHeapStatistics } from "node:v8";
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
 * How long a server stays idle before its USS is read: V8 starts shrinking a heap 30 s after work by default
 * (`--gc-memory-reducer-start-delay-ms`), and p4's server runs with V8's defaults (a session worker with 8 s,
 * `WORKER_V8_FLAGS` of `src/install.ts`). Read by `settled` alone, the same server measured 119 to 138 MiB from run to
 * run (`bench:compare --base HEAD`, slayer, 2026-11-30), as the reducer had run or not.
 */
const SERVER_REDUCER_MS = 32_000;

/**
 * The threshold of a settled server's USS: after the reducer's wait the same server still moved by up to 4 MiB from
 * round to round (74.0 to 78.4 MiB, `bench:compare --base HEAD`, slayer, 2026-11-30), where a worker moves by under
 * 0.2 MiB (the default 0.5 MiB fits a worker).
 */
export const SERVER_USS_THRESHOLD: Threshold = { kind: "absolute", amount: 2 };

/** The settled USS of the server `pid` in bytes: read as `settled` reads, once V8 had the time to shrink its heap. */
export async function settledServer(pid: number): Promise<number> {
	await sleep(SERVER_REDUCER_MS);
	return settled(pid);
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
