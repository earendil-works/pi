// What the benches measure and how they print it (`performance.md`): a process's USS read once it settled, medians
// with min and max, one line per number.

import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

/** The USS of `pid` in KiB once it settled: it moved less than 0.25 MiB over 4 s, or 40 s passed. */
export async function settled(pid: number): Promise<number> {
	const deadline = Date.now() + 40_000;
	let last = await uss(pid);
	for (;;) {
		await sleep(4000);
		const now = await uss(pid);
		if (Math.abs(now - last) < 256 || Date.now() > deadline) return now;
		last = now;
	}
}

/** The USS of `pid` in KiB: `Private_Clean + Private_Dirty`. */
export async function uss(pid: number): Promise<number> {
	const rollup = await readFile(`/proc/${pid}/smaps_rollup`, "utf8");
	const kb = (field: string) => Number(new RegExp(`^${field}:\\s+(\\d+)`, "m").exec(rollup)?.[1] ?? 0);
	return kb("Private_Clean") + kb("Private_Dirty");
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
	console.log(`${name.padEnd(56)}${value}`);
}
