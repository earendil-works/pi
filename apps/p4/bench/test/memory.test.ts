// The benches' memory readings (`bench/support/memory.ts`): a process's USS in bytes, the same as `/proc` counts it in
// KiB; `settled` answers once the USS stops moving, within its bound; `settledAll` reads several processes at once;
// `allocatedPerCall`, in a fresh process (its first measurement would count the JIT's first use), reads a few bytes at
// most for a call that allocates nothing and about 32 for a call that keeps one small object, already at 10,000 calls:
// the median of 5 readings, as `allocated` records it, since one reading can be off by tens of bytes either way.

import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { settled, settledAll, uss } from "../support/memory.ts";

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

	it("is read settled once it stops moving, for each process at once", async () => {
		const idle = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60_000)"], { stdio: "ignore" });
		try {
			const [one, two] = await settledAll([idle.pid!, idle.pid!]);
			assert.ok(one! > 1024 * 1024 && two! > 1024 * 1024);
			assert.ok((await settled(idle.pid!)) > 1024 * 1024);
		} finally {
			idle.kill();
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
