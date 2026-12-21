// Only Node's worker compile cache is shared, for this run alone, and never over a cache already there.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { warmWorkers } from "./worker-cache.ts";

describe("warmWorkers", () => {
	it("links only node to a folder of the run; one Pi's close leaves the other's cache", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "pi-roam-caches-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		const a = join(root, "a");
		const b = join(root, "b");
		await Promise.all([warmWorkers(a), warmWorkers(b)]);
		assert.notEqual(await realpath(a), await realpath(b));
		const shared = await realpath(join(a, "node"));
		assert.equal(shared, join(await realpath(tmpdir()), "worker-cache"));
		await rm(a, { recursive: true });
		assert.equal(await realpath(join(b, "node")), shared);
	});

	it("never replaces an existing worker cache", async (t) => {
		const cache = await mkdtemp(join(tmpdir(), "pi-roam-cache-"));
		t.after(() => rm(cache, { recursive: true, force: true }));
		await mkdir(join(cache, "node"));
		await assert.rejects(warmWorkers(cache), { code: "EEXIST" });
		assert.equal(await realpath(join(cache, "node")), join(await realpath(cache), "node"));
	});
});
