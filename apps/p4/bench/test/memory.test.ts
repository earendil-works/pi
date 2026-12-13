// The benches' memory readings (`bench/support/memory.ts`): a process's USS in bytes, the same as `/proc` counts it in
// KiB; `settled` answers once the USS stops moving, by p3's memory test's rule (12 s in at the earliest, so the
// release a worker's memory reducer makes 8 s after its work is in the reading; 40 s at the latest); `settledAll` reads
// several processes at once;
// `allocatedPerCall`, in a fresh process (its first measurement would count the JIT's first use), reads a few bytes at
// most for a call that allocates nothing and about 32 for a call that keeps one small object, already at 10,000 calls:
// the median of 5 readings, as `allocated` records it, since one reading can be off by tens of bytes either way;
// `allocatedPerAwaitedCall` reads an awaited async call one after another: an async no-op's promise, and about 32 bytes
// more for one that keeps one small object.

import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";
import { isSettled, type Sample, settled, settledAll, uss } from "../support/memory.ts";

const run = promisify(execFile);

/** The module under test, as a fresh process imports it. */
const MEMORY = fileURLToPath(new URL("../support/memory.ts", import.meta.url));

describe("USS", () => {
	it("is Private_Clean plus Private_Dirty in bytes", async () => {
		const rollup = await readFile(`/proc/${process.pid}/smaps_rollup`, "utf8");
		const kib = (field: string) => Number(new RegExp(`^${field}:\\s+(\\d+)`, "m").exec(rollup)![1]);
		const bytes = await uss(process.pid);
		// The heap moves between the two reads: within 1 MiB.
		assert.ok(Math.abs(bytes - (kib("Private_Clean") + kib("Private_Dirty")) * 1024) < 1024 * 1024);
	});

	it("is read settled once it stops moving, for each process at once", { timeout: 120_000 }, async () => {
		// Alive until the case kills it: each reading may take its 40 s cap (two in turn, so a 60 s child could end first).
		const idle = spawn(process.execPath, ["-e", "setInterval(() => {}, 60_000)"], { stdio: "ignore" });
		try {
			const [one, two] = await settledAll([idle.pid!, idle.pid!]);
			assert.ok(one! > 1024 * 1024 && two! > 1024 * 1024);
			assert.ok((await settled(idle.pid!)) > 1024 * 1024);
		} finally {
			idle.kill();
		}
	});
});

/** Samples every 250 ms from `from` to `to` (ms), each `kib(t)` KiB, in bytes. */
const samples = (from: number, to: number, kib: (t: number) => number): Sample[] =>
	Array.from({ length: (to - from) / 250 + 1 }, (_, i) => ({ t: from + i * 250, bytes: kib(from + i * 250) * 1024 }));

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
		const stepped = samples(0, 14_000, (t) => (t < 12_000 ? 30_000 : 30_300));
		assert.equal(isSettled(stepped, 0, 14_000), false);
	});

	it("reads a release the memory reducer makes 8 s after the work, not the plateau before it", async () => {
		// The harness's review round 2: a rule that took two equal readings 4 s apart read 43,000 KiB at 4 s. The real
		// `settled` loop runs here on a virtual clock and a virtual `/proc`: 43,000 KiB until 8 s, then 34,000.
		const built = await build({
			entryPoints: [fileURLToPath(new URL("../support/memory.ts", import.meta.url))],
			bundle: true,
			write: false,
			platform: "node",
			format: "esm",
			logLevel: "error",
			// The module's own URL, which its `GC_PLUGIN` path reads at load; a `data:` URL has no `../`.
			define: { "import.meta.url": JSON.stringify(new URL("../support/memory.ts", import.meta.url).href) },
			plugins: [
				{
					name: "virtual-clock",
					setup(plugin) {
						plugin.onResolve({ filter: /^node:(fs\/promises|timers\/promises)$|local-socket/ }, ({ path }) => ({
							path,
							namespace: "virtual",
						}));
						plugin.onLoad({ filter: /.*/, namespace: "virtual" }, ({ path }) => ({
							contents: path.includes("local-socket")
								? "export const askServer = async () => undefined;"
								: path.includes("fs")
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
			const memory = (await import(
				`data:text/javascript;base64,${Buffer.from(built.outputFiles[0]!.text).toString("base64")}`
			)) as { settled: typeof settled };
			const bytes = await memory.settled(1);
			assert.deepEqual({ ms: virtual.virtualMs, kib: bytes / 1024 }, { ms: 12_000, kib: 34_000 });
		} finally {
			Date.now = now;
			delete virtual.virtualMs;
		}
	});
});

describe("allocatedPerCall", () => {
	it("reads a few bytes for no allocation and about 32 for one small object kept, in a fresh process", async () => {
		// The median of 5 readings, as `allocated` records them: one reading can be off by tens of bytes either way.
		const script = [
			`import { allocatedPerCall } from ${JSON.stringify(MEMORY)};`,
			"let sink = 0;",
			"const kept = [];",
			"const median = (read) => Array.from({ length: 5 }, read).sort((a, b) => a - b)[2];",
			"const none = median(() => allocatedPerCall(() => { sink += 1; }, 10_000));",
			"const one = median(() => allocatedPerCall(() => { kept[0] = { sink }; }, 10_000));",
			"console.log(JSON.stringify({ none, one }));",
		].join("\n");
		const { stdout } = await run(process.execPath, ["--input-type=module", "--conditions=source", "-e", script]);
		const { none, one } = JSON.parse(stdout) as { none: number; one: number };
		assert.ok(none < 8, `${none} bytes per call allocating nothing`);
		assert.ok(one > 16 && one < 64, `${one} bytes per call keeping one object`);
	});
});

describe("allocatedPerAwaitedCall", () => {
	it("reads an awaited async call's own allocation, and about 32 bytes more for one small object kept", async () => {
		const script = [
			`import { allocatedPerAwaitedCall } from ${JSON.stringify(MEMORY)};`,
			"let sink = 0;",
			"const kept = [];",
			"const median = async (read) => { const all = []; for (let i = 0; i < 5; i++) all.push(await read()); return all.sort((a, b) => a - b)[2]; };",
			// 100,000 calls: below that a reading may still count the unoptimized call's own frames.
			"const none = await median(() => allocatedPerAwaitedCall(async () => { sink += 1; }, 100_000));",
			"const one = await median(() => allocatedPerAwaitedCall(async () => { kept[0] = { sink }; }, 100_000));",
			"console.log(JSON.stringify({ none, one }));",
		].join("\n");
		const { stdout } = await run(process.execPath, ["--input-type=module", "--conditions=source", "-e", script]);
		const { none, one } = JSON.parse(stdout) as { none: number; one: number };
		assert.ok(none < 200, `${none} bytes per awaited async no-op`);
		assert.ok(one - none > 16 && one - none < 64, `${one - none} bytes more per call keeping one object`);
	});
});
