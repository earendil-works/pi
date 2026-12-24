// Only Node's worker compile cache is shared, for this run alone, and never over a cache already there.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readlink, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { leaseServer } from "../src/api/v1/testing/kept-servers.ts";
import { inOneDirectory } from "../src/files.ts";
import { PLUGINS } from "../src/install.ts";
import { onlyBuiltIns } from "./support.ts";
import { warmWorkers } from "./worker-cache.ts";

describe("warmWorkers", () => {
	it("links only workers to a folder of the run; one Pi's close leaves the other's cache", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "pi-roam-caches-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		const a = join(root, "a");
		const b = join(root, "b");
		await Promise.all([warmWorkers(a), warmWorkers(b)]);
		assert.notEqual(await realpath(a), await realpath(b));
		const shared = await realpath(join(a, "workers"));
		assert.equal(shared, join(await realpath(tmpdir()), "worker-cache"));
		await rm(a, { recursive: true });
		assert.equal(await realpath(join(b, "workers")), shared);
	});

	it("two fresh page servers share bytecode but a same-length edit at the same path runs the new source", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-worker-source-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const source = join(dir, "entry.mts");
		const run = async (value: string) => {
			const lease = await leaseServer({ leaveOut: onlyBuiltIns(), ownServer: "fresh compile cache link" }, context);
			try {
				const cache = join(inOneDirectory(lease.server.dataDir).cache, "workers");
				assert.equal(await realpath(cache), join(await realpath(tmpdir()), "worker-cache"));
				await writeFile(
					source,
					`import { getCompileCacheDir } from "node:module";
if (!getCompileCacheDir()) throw new Error("compile cache disabled");
const answer: string = "${value}";
process.stdout.write(answer);
`,
				);
				const { stdout } = await promisify(execFile)(process.execPath, [source], {
					env: { ...process.env, NODE_COMPILE_CACHE: cache },
				});
				return stdout;
			} finally {
				await lease.release(undefined, context);
			}
		};
		assert.equal(await run("one"), "one");
		assert.equal(await run("two"), "two");
	});

	it("leaves the cache private on an explicit built-in root, even the checkout's", async () => {
		const lease = await leaseServer({ leaveOut: onlyBuiltIns(), builtIn: PLUGINS }, context);
		try {
			const cache = join(inOneDirectory(lease.server.dataDir).cache, "workers");
			await assert.rejects(readlink(cache), { code: "ENOENT" });
		} finally {
			await lease.release(undefined, context);
		}
	});

	it("never replaces an existing worker cache", async (t) => {
		const cache = await mkdtemp(join(tmpdir(), "pi-roam-cache-"));
		t.after(() => rm(cache, { recursive: true, force: true }));
		await mkdir(join(cache, "workers"));
		await assert.rejects(warmWorkers(cache), { code: "EEXIST" });
		assert.equal(await realpath(join(cache, "workers")), join(await realpath(cache), "workers"));
	});
});
