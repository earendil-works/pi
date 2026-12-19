// Tests of a source checkout's worker bundle (`src/worker-bundle.ts`): the worker and the code-mode worker bundled with
// the release's options into the server process's own folder, a gone process's folder removed, and a worker started
// as it answers loads (its entry runs as a worker only when forked with IPC: without, it loads and exits 0).

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { bundleWorker } from "../src/worker-bundle.ts";

/** p4's directory in the checkout. */
const P4 = fileURLToPath(new URL("../", import.meta.url));

describe("a checkout's worker bundle", () => {
	it("bundles the workers into the process's own folder, removes a gone process's, and starts as a release's", async () => {
		const bundles = join(P4, ".worker-bundles");
		const own = join(bundles, String(process.pid));
		// Above any system's largest process id: no process has it.
		const gone = join(bundles, "999999999");
		await mkdir(gone, { recursive: true });
		try {
			const start = await bundleWorker(P4, context);
			assert.equal(start.entry, join(own, "worker.js"));
			assert.equal(existsSync(join(own, "codemode-worker.js")), true);
			assert.equal(existsSync(gone), false);
			// The workspace packages are in the bundle: it resolves nothing from their sources.
			assert.equal(start.execArgv.includes("--conditions=source"), false);
			await promisify(execFile)(process.execPath, [...start.execArgv, start.entry]);
		} finally {
			await rm(own, { recursive: true, force: true });
			await rm(gone, { recursive: true, force: true });
		}
	});
});
