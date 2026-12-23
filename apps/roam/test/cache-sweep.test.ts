// What a start clears out of the cache directory (`src/cache-sweep.ts`): the old compile cache and other Node versions'
// code; nothing else, through no link, and never in the start's way.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { sweepCache } from "../src/cache-sweep.ts";
import { onlyBuiltIns } from "./support.ts";
import { eventually } from "./until.ts";

const OWN = `${process.version}-x64-0123abcd-1000`;

/** A folder with an empty file at each of `paths`. */
async function folder(t: TestContext, paths: readonly string[]): Promise<string> {
	const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-sweep-")));
	t.after(() => rm(root, { recursive: true, force: true }));
	for (const path of paths) {
		await mkdir(dirname(join(root, path)), { recursive: true });
		await writeFile(join(root, path), "");
	}
	return root;
}

describe("a start's sweep of the cache directory", () => {
	it("removes the old compile cache and other Node versions' code, and nothing else", async (t) => {
		const kept = [`workers/${OWN}/a`, "workers/notes/b", "v8/c/d", "models/e.json"];
		const cache = await folder(t, [...kept, "node/v26.1.0-x64-1-1000/f", "node/g", "workers/v24.4.1-x64-1-1000/h/i"]);
		await sweepCache(cache, undefined);
		const left = await readdir(cache, { recursive: true, withFileTypes: true });
		const files = left.filter((entry) => entry.isFile()).map(({ parentPath, name }) => join(parentPath, name));
		assert.deepEqual(files.sort(), kept.map((path) => join(cache, path)).sort());
		assert.deepEqual((await readdir(cache)).sort(), ["models", "v8", "workers"]);
		assert.deepEqual((await readdir(join(cache, "workers"))).sort(), ["notes", OWN].sort());
	});

	it("goes through no link: not one in a cache's place, nor one inside", async (t) => {
		const cache = await folder(t, ["mine/v24.4.1-x64-1-1000/a", "mine/b", "old/c"]);
		const mine = join(cache, "mine");
		await symlink(mine, join(cache, "node"));
		await symlink(mine, join(cache, "workers"));
		await sweepCache(cache, undefined);
		await rm(join(cache, "node"));
		await mkdir(join(cache, "node"));
		await symlink(mine, join(cache, "node", "link"));
		await sweepCache(cache, undefined);
		assert.ok(!existsSync(join(cache, "node")), "the link inside went as a link");
		assert.deepEqual((await readdir(mine)).sort(), ["b", "v24.4.1-x64-1-1000"]);
	});

	it("ends when the server closes, without an error, and goes on at the next start", async (t) => {
		const cache = await folder(
			t,
			["a", "b", "c", "d", "e"].map((name) => `node/${name}`),
		);
		const closing = new AbortController();
		const { signal } = closing;
		const check = signal.throwIfAborted.bind(signal);
		let looked = 0;
		// Asked before each file: the server closes as the third one's turn comes.
		t.mock.method(signal, "throwIfAborted", () => {
			if (++looked === 3) closing.abort();
			check();
		});
		await sweepCache(cache, signal);
		assert.equal((await readdir(join(cache, "node"))).length, 3, "stopped on its way");
		await sweepCache(cache, undefined);
		assert.ok(!existsSync(join(cache, "node")));
	});

	it("a server's start does it on its own, once it serves", async (t) => {
		const dataDir = await folder(t, ["cache/node/v26.1.0-x64-1-1000/a"]);
		const server = await testServer({ dataDir, leaveOut: onlyBuiltIns() }, context);
		t.after(() => server.close(context));
		await eventually(() => assert.ok(!existsSync(join(dataDir, "cache", "node")), "the old cache is still there"));
		assert.deepEqual(server.errors, []);
	});
});
