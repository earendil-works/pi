// The benches' settling rule and budget (`bench/measure.ts`, p3's memory test's): an idle process counts as settled once 12 s
// passed and its USS held still for 4 s, or 40 s passed, so a release the memory reducer makes 8 s after the last work
// is in the reading.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { isSettled, type Sample, type settled, withinBudget } from "../bench/measure.ts";

/** Samples every 250 ms from `from` to `to` (ms), each `kib(t)`. */
const samples = (from: number, to: number, kib: (t: number) => number): Sample[] =>
	Array.from({ length: (to - from) / 250 + 1 }, (_, i) => ({ t: from + i * 250, kib: kib(from + i * 250) }));

describe("settling", () => {
	it("calls a process settled once its USS held still for 4 s, 12 s in at the earliest, 40 s at the latest", () => {
		const flat = (t: number) => (t >= 0 ? 30_000 : 0);
		assert.equal(isSettled(samples(0, 11_000, flat), 0, 11_000), false);
		assert.equal(isSettled(samples(0, 12_000, flat), 0, 12_000), true);
		// Still falling: not settled until it holds, or 40 s passed.
		const falling = samples(0, 20_000, (t) => 40_000 - t);
		assert.equal(isSettled(falling, 0, 20_000), false);
		assert.equal(isSettled(falling, 0, 40_000), true);
		// A step of 0.3 MiB 2 s ago.
		assert.equal(
			isSettled(
				samples(0, 14_000, (t) => (t < 12_000 ? 30_000 : 30_300)),
				0,
				14_000,
			),
			false,
		);
	});

	it("reads a release the memory reducer makes 8 s after the work, not the plateau before it", async () => {
		// Astra's repro (review round 2): the earlier rule took two equal readings 4 s apart, 43,000 KiB at 4 s. The real
		// `settled` loop runs here on a virtual clock and a virtual `/proc`: 43,000 KiB until 8 s, then 34,000.
		const built = await build({
			entryPoints: [fileURLToPath(new URL("../bench/measure.ts", import.meta.url))],
			bundle: true,
			write: false,
			platform: "node",
			format: "esm",
			logLevel: "error",
			plugins: [
				{
					name: "virtual-clock",
					setup(plugin) {
						plugin.onResolve({ filter: /^node:(fs\/promises|timers\/promises)$/ }, ({ path }) => ({
							path,
							namespace: "virtual",
						}));
						plugin.onLoad({ filter: /.*/, namespace: "virtual" }, ({ path }) => ({
							contents: path.includes("fs")
								? 'export const readFile = async () => "Private_Clean: 0\\nPrivate_Dirty: " + (globalThis.virtualMs < 8000 ? 43000 : 34000) + "\\n";'
								: "export const setTimeout = async (ms) => { globalThis.virtualMs += ms; };",
						}));
					},
				},
			],
		});
		const virtual = globalThis as { virtualMs?: number };
		virtual.virtualMs = 0;
		const now = Date.now;
		Date.now = () => virtual.virtualMs!;
		try {
			const measure = (await import(
				`data:text/javascript;base64,${Buffer.from(built.outputFiles[0]!.text).toString("base64")}`
			)) as { settled: typeof settled };
			const kib = await measure.settled(1);
			assert.deepEqual({ ms: virtual.virtualMs, kib }, { ms: 12_000, kib: 34_000 });
		} finally {
			Date.now = now;
			delete virtual.virtualMs;
		}
	});

	it("fails the memory test above the budget in one of its phases, naming the worker, the phase and the peak", () => {
		// Astra's repro (review round 3): a 60 MiB peak outside the image printed EXCEEDED and the run passed.
		const pids = [11, 12];
		const phases = [
			{ phase: "idle", pids, kib: [20 * 1024, 21 * 1024] },
			{ phase: "the burst", pids, kib: [44 * 1024, 60 * 1024] },
		];
		assert.throws(() => withinBudget(phases, 55), /USS above 55 MiB: worker 12: 60\.0 MiB in the burst$/);
		withinBudget([{ phase: "the burst", pids, kib: [55 * 1024, 44 * 1024] }], 55);
	});
});
