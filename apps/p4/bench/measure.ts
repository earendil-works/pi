// What the benches measure and how they print it (`performance.md`): a process's USS sampled every 250 ms and read once
// it settled (p3's memory test's rule), where it sits (V8's heap, glibc's arena, the rest), medians with min and max,
// one line per number.

import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

/** How often a process's USS is sampled. */
export const SAMPLE_MS = 250;

/**
 * An idle phase lasts at least this long before it counts as settled: a worker's memory reducer starts 8 s after its
 * last work (`--gc-memory-reducer-start-delay-ms=8000`, `WORKER_V8_FLAGS`), and its release must be in the reading.
 */
const SETTLE_MIN_MS = 12_000;

/** Settled: the USS moved less than this (KiB) over `STABLE_MS`. */
const STABLE_KIB = 256;
const STABLE_MS = 4000;

/** An idle phase lasts at most this long, settled or not. */
const SETTLE_MAX_MS = 40_000;

/** One sample of a process's USS: when (ms since the epoch) and how much (KiB). */
export type Sample = { readonly t: number; readonly kib: number };

/**
 * Whether a process idle since `since` settled by `now`, from its `samples` (oldest first, one each `SAMPLE_MS`): 40 s
 * passed, or 12 s passed and its USS moved less than 0.25 MiB over the last 4 s (p3's memory test,
 * `753bc0bb2:apps/p3/old/test/release/memory.test.ts`).
 */
export function isSettled(samples: readonly Sample[], since: number, now: number): boolean {
	if (now - since >= SETTLE_MAX_MS) return true;
	if (now - since < SETTLE_MIN_MS) return false;
	let count = 0;
	let low = Number.POSITIVE_INFINITY;
	let high = Number.NEGATIVE_INFINITY;
	for (let i = samples.length - 1; i >= 0 && samples[i]!.t >= now - STABLE_MS; i--) {
		count++;
		low = Math.min(low, samples[i]!.kib);
		high = Math.max(high, samples[i]!.kib);
	}
	return count >= STABLE_MS / SAMPLE_MS - 1 && high - low < STABLE_KIB;
}

/** The USS of `pid` in KiB once it settled (`isSettled`), sampled from now on. */
export async function settled(pid: number): Promise<number> {
	const since = Date.now();
	const samples: Sample[] = [];
	for (;;) {
		const t = Date.now();
		const kib = await uss(pid);
		samples.push({ t, kib });
		if (isSettled(samples, since, t)) return kib;
		await sleep(SAMPLE_MS);
	}
}

/** The USS of `pid` in KiB: `Private_Clean + Private_Dirty`. */
export async function uss(pid: number): Promise<number> {
	const rollup = await readFile(`/proc/${pid}/smaps_rollup`, "utf8");
	const kb = (field: string) => Number(new RegExp(`^${field}:\\s+(\\d+)`, "m").exec(rollup)?.[1] ?? 0);
	return kb("Private_Clean") + kb("Private_Dirty");
}

/**
 * Where `pid`'s USS sits, in KiB, by mapping: glibc's main arena (`[heap]`), anonymous memory (V8's heap pages, other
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
		if (field !== null) sums[into] += Number(field[1]);
	}
	return sums;
}

/** One phase's peak USS of each worker (KiB), by pid. */
export type PhasePeaks = { readonly phase: string; readonly pids: readonly number[]; readonly kib: readonly number[] };

/**
 * Throws when a worker's USS went above `budgetMiB` in one of `phases`, naming each such worker, phase and peak (p3's
 * memory test's `withinBudget`): the memory test fails, after it printed its rows.
 */
export function withinBudget(phases: readonly PhasePeaks[], budgetMiB: number): void {
	const over = phases.flatMap(({ phase, pids, kib }) =>
		pids.flatMap((pid, i) => (kib[i]! / 1024 > budgetMiB ? [`worker ${pid}: ${mib(kib[i]!)} in ${phase}`] : [])),
	);
	if (over.length > 0) throw new Error(`USS above ${budgetMiB} MiB: ${over.join("; ")}`);
}

/** The median of `values`. */
export function median(values: readonly number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)]!;
}

/** `values` as milliseconds: median, min, max and how many, with `digits` decimals. */
export function stats(values: readonly number[], digits = 0): string {
	const ms = (value: number) => value.toFixed(digits);
	return `median ${ms(median(values))} ms (min ${ms(Math.min(...values))}, max ${ms(Math.max(...values))}, n ${values.length})`;
}

/** `kib` in MiB, one decimal. */
export function mib(kib: number): string {
	return `${(kib / 1024).toFixed(1)} MiB`;
}

/** Prints one number: its name, padded, then its value. */
export function line(name: string, value: string): void {
	console.log(`${name.padEnd(55)} ${value}`);
}
