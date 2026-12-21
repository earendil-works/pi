// The benches' memory readings (`performance.md`), every one in bytes: a process's USS from `/proc`,
// read once it settled by p3's memory test's rule (sampled every 250 ms, 12 s idle at least, so a worker's memory
// reducer has run; a server's after a full garbage collection, through the bench's `gc` plugin), where it sits by
// mapping, and the bytes the JavaScript heap allocates per call of a function. And the session worker's budget and the
// server's threshold, in MiB as memory metrics record them.

import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { GCProfiler, getHeapStatistics } from "node:v8";
import { askServer } from "../../src/local-socket.ts";
import type { Threshold } from "./result.ts";

/** `performance.md`'s budget: no session worker's settled USS above 55 MiB in a release run. */
export const WORKER_BUDGET_MIB = 55;

/**
 * What a session worker's memory row declares: the 55 MiB budget in a run of the release `release` names; none from
 * source (`undefined`), where a worker transpiles and loads unbundled sources and reads near twice a release's.
 */
export function workerBudget(release: string | undefined): { readonly budget?: number } {
	return release === undefined ? {} : { budget: WORKER_BUDGET_MIB };
}

/** How often `settled` samples a process's USS. */
export const SAMPLE_MS = 250;

/**
 * An idle process is read settled no sooner than this: a session worker's memory reducer starts 8 s after its last
 * work (`--gc-memory-reducer-start-delay-ms=8000`, `WORKER_V8_FLAGS`), and what it releases must be in the reading.
 */
const SETTLE_MIN_MS = 12_000;

/** Settled: the USS moved less than `STABLE_BYTES` (0.25 MiB) over `STABLE_MS`. */
const STABLE_BYTES = 256 * 1024;
const STABLE_MS = 4000;

/** An idle process is read at the latest this long after `settled` started, settled or not. */
const SETTLE_MAX_MS = 40_000;

/** One sample of a process's USS: when (ms since the epoch) and how much (bytes). */
export type Sample = { readonly t: number; readonly bytes: number };

/**
 * Whether a process idle since `since` settled by `now`, from its `samples` (oldest first, one each `SAMPLE_MS`), by
 * p3's memory test's rule (`753bc0bb2:apps/p3/old/test/release/memory.test.ts`): 40 s passed, or 12 s passed and its
 * USS moved less than 0.25 MiB over the last 4 s.
 */
export function isSettled(samples: readonly Sample[], since: number, now: number): boolean {
	if (now - since >= SETTLE_MAX_MS) return true;
	if (now - since < SETTLE_MIN_MS) return false;
	let count = 0;
	let low = Number.POSITIVE_INFINITY;
	let high = Number.NEGATIVE_INFINITY;
	for (let i = samples.length - 1; i >= 0 && samples[i]!.t >= now - STABLE_MS; i--) {
		count++;
		low = Math.min(low, samples[i]!.bytes);
		high = Math.max(high, samples[i]!.bytes);
	}
	return count >= STABLE_MS / SAMPLE_MS - 1 && high - low < STABLE_BYTES;
}

/** The USS of `pid` in bytes once it settled (`isSettled`), sampled every `SAMPLE_MS` from now on. */
export async function settled(pid: number): Promise<number> {
	const since = Date.now();
	const samples: Sample[] = [];
	for (;;) {
		const t = Date.now();
		const bytes = await uss(pid);
		samples.push({ t, bytes });
		if (isSettled(samples, since, t)) return bytes;
		await sleep(SAMPLE_MS);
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
 * Where `pid`'s USS sits, in bytes, by mapping: glibc's main arena (`[heap]`), anonymous memory (V8's heap pages, other
 * malloc arenas, thread stacks) and file-backed pages (the binary's and libraries' private pages).
 */
export async function ussByMapping(pid: number): Promise<{ arena: number; anonymous: number; files: number }> {
	const smaps = await readFile(`/proc/${pid}/smaps`, "utf8");
	const sums = { arena: 0, anonymous: 0, files: 0 };
	let into: keyof typeof sums = "anonymous";
	for (const line of smaps.split("\n")) {
		const mapping = /^[0-9a-f]+-[0-9a-f]+ \S+ \S+ \S+ \S+\s*(.*)$/.exec(line);
		if (mapping !== null) {
			const name = mapping[1]!;
			into = name === "[heap]" ? "arena" : name === "" || name.startsWith("[") ? "anonymous" : "files";
			continue;
		}
		const field = /^Private_(?:Clean|Dirty):\s+(\d+)/.exec(line);
		if (field !== null) sums[into] += Number(field[1]) * 1024;
	}
	return sums;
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
	const window = allocationWindow();
	for (let call = 0; call < calls; call++) fn();
	return window.close() / calls;
}

/**
 * `allocatedPerCall` for an async call: `fn` awaited `calls` times, one after another, so each call settles before the
 * next starts and nothing piles up (a loop that only starts async calls measures none of their settling). Counts what
 * the calls' promises and continuations allocate, as the heap's accounting sees it: compare with an unwrapped call of
 * the same shape.
 */
export async function allocatedPerAwaitedCall(fn: () => Promise<unknown>, calls: number): Promise<number> {
	await measureAwaitedAllocation(fn, calls);
	return measureAwaitedAllocation(fn, calls);
}

/** One measurement of `allocatedPerAwaitedCall`. */
async function measureAwaitedAllocation(fn: () => Promise<unknown>, calls: number): Promise<number> {
	const window = allocationWindow();
	for (let call = 0; call < calls; call++) await fn();
	return window.close() / calls;
}

/** The heap's bytes allocated from now until `close`: what every collection meanwhile freed plus what it grew by. */
function allocationWindow(): { close(): number } {
	const profiler = new GCProfiler();
	profiler.start();
	const before = getHeapStatistics().used_heap_size;
	return {
		close: () => {
			const after = getHeapStatistics().used_heap_size;
			const freed = profiler
				.stop()
				.statistics.reduce(
					(sum, gc) => sum + gc.beforeGC.heapStatistics.usedHeapSize - gc.afterGC.heapStatistics.usedHeapSize,
					0,
				);
			return freed + after - before;
		},
	};
}
