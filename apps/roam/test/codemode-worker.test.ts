// The entry a session worker gives its script threads (`codemodeWorker`, `src/worker.ts`): scripts run from it, their
// code kept in the worker's compile cache, though the thread's environment names none.

import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { CodemodeSandbox } from "@earendil-works/pi-roam/v1/worker";
import { codemodeWorker } from "../src/worker.ts";
import { eventually } from "./until.ts";

it("keeps a script thread's code in the worker's compile cache, which its environment doesn't name", async (t) => {
	// As in a worker, which took the variable out of its environment.
	const before = process.env.NODE_COMPILE_CACHE;
	delete process.env.NODE_COMPILE_CACHE;
	// A name the entry has to quote.
	const cache = await mkdtemp(join(tmpdir(), "pi-roam-script's cache #1 %20-"));
	t.after(async () => {
		if (before !== undefined) process.env.NODE_COMPILE_CACHE = before;
		await rm(cache, { recursive: true, force: true });
	});
	const exited = { thread: false };
	const sandbox = new CodemodeSandbox({
		workerUrl: codemodeWorker(cache),
		onWorkerStarted: (exit) => {
			void exit.then(() => {
				exited.thread = true;
			});
		},
	});
	const result = await sandbox.execute("return 1 + 1");
	assert.deepEqual(result.ok && result.value, 2);
	// The thread writes its code as it ends, after its script's answer: nothing writes in the folder once it has.
	await eventually(() => exited.thread, Boolean);
	// Files: the folder of its version Node makes as soon as the cache is on.
	const kept = (await readdir(cache, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
	assert.notEqual(kept.length, 0, "nothing was kept");
});
