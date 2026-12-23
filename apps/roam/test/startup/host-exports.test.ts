// A test's builds check the Node host packages against the modules its hosts loaded, with no build to read names.

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { describe, it } from "node:test";
import { stop } from "esbuild";
import { HOST_EXPORTS } from "../../src/api/v1/testing/host-exports.ts";
import { SERVER_MODULES } from "../../src/server.ts";
import { WORKER_MODULES } from "../../src/worker.ts";

describe("the test process's host packages", () => {
	it("reads the server's and worker's names from their modules without starting esbuild", async (t) => {
		// With a fresh service, even a successful fallback build would have to spawn a child.
		await stop();
		const spawn = t.mock.method(childProcess, "spawn");
		for (const [specifier, module] of Object.entries({ ...SERVER_MODULES, ...WORKER_MODULES })) {
			const names = await HOST_EXPORTS.names(specifier, "node");
			assert.equal(spawn.mock.callCount(), 0, `no bundle to read the exports of ${specifier}`);
			assert.deepEqual(names, new Set(Object.keys(module)), specifier);
		}
	});
});
