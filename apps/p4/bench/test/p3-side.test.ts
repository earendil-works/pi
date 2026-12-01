// The p3 side of the runner and apply benches (`bench/support/p3-side.ts`), which `bench:compare --against p3` runs:
// `forP3` rewrites the bench plugin's imports of p4's API to p3's in its `.ts` files only; `p3Reloaded` takes a host of
// p3's apply answer as reloaded only with no plugin failed, not stopped and no error; `p3Driver` starts a worker on p3
// through the owner's client, on a session made first, and reads the version the worker's object shows.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { eventually } from "../../test/until.ts";
import { launchTracked } from "../support/launched.ts";
import { forP3, P3_COMMAND, p3Driver, p3Reloaded } from "../support/p3-side.ts";

/** The runner bench's worker plugin, as written for p4. */
const PLUGIN = fileURLToPath(new URL("../plugins/worker-start/", import.meta.url));

/** The case's directory. */
let root: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "p4-bench-p3-side-"));
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

describe("forP3", () => {
	it("rewrites the imports of p4's API to p3's in the plugin's .ts files only", async () => {
		const dir = join(root, "plugin");
		await cp(PLUGIN, dir, { recursive: true });
		await writeFile(join(dir, "notes.md"), 'import "@earendil-works/p4/v1";\n');
		await forP3(dir);
		const contract = await readFile(join(dir, "contract.ts"), "utf8");
		assert.match(contract, /from "@earendil-works\/p3\/v1"/);
		assert.doesNotMatch(contract, /@earendil-works\/p4\//);
		assert.equal(await readFile(join(dir, "notes.md"), "utf8"), 'import "@earendil-works/p4/v1";\n');
	});
});

describe("p3Reloaded", () => {
	it("is true only for a host with no plugin failed, not stopped and with no error", () => {
		assert.equal(p3Reloaded({ host: "server" }), true);
		assert.equal(p3Reloaded({ host: "server", failed: [] }), true);
		assert.equal(p3Reloaded({ host: "server", failed: ["bench.worker"] }), false);
		assert.equal(p3Reloaded({ host: "session a", stopped: true }), false);
		assert.equal(p3Reloaded({ host: "session a", error: "gone" }), false);
	});
});

describe("p3Driver", () => {
	it(
		"starts a worker on p3 through the owner's client and reads its object's version",
		{ timeout: 120_000 },
		async () => {
			const dataDir = join(root, "pi");
			const plugin = join(dataDir, "plugins", "worker-start");
			await mkdir(dataDir, { mode: 0o700 });
			await cp(PLUGIN, plugin, { recursive: true });
			await forP3(plugin);
			const server = await launchTracked(P3_COMMAND, dataDir, { ...process.env, NODE_COMPILE_CACHE: undefined });
			try {
				const driver = await p3Driver(dataDir, server.port);
				try {
					assert.ok((await driver.start(0)) > 0);
					assert.deepEqual(
						await eventually(
							() => driver.versions(),
							(versions) => versions[0] === "0",
						),
						["0"],
					);
				} finally {
					await driver.close();
				}
			} finally {
				await server.stop();
			}
		},
	);
});
