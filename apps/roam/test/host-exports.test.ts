// A test's builds check Node host packages against the loaded modules; browser packages share successful reads per run.

import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { buildFacet, discoverPlugins, HostExports } from "@earendil-works/chord/plugins";
import { stop } from "esbuild";
import { HOST_EXPORTS, RunHostExports } from "../src/api/v1/testing/host-exports.ts";
import { KINDS } from "../src/app.ts";
import { PLUGIN_API, PLUGIN_HOSTS } from "../src/install.ts";
import { SERVER_MODULES } from "../src/server.ts";
import { WORKER_MODULES } from "../src/worker.ts";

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

const API = "@earendil-works/pi-roam/v1";

/** Each new RunHostExports stands for a fresh test process, with nothing kept in memory. */
async function folder(t: TestContext) {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "host-names-")));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

describe("the test run's browser host names", () => {
	it("a hit checks every imported name and still refuses a nonexistent one", async (t) => {
		const dir = await folder(t);
		const names = await new RunHostExports(dir, PLUGIN_HOSTS).names(API, "browser");
		assert.ok(names?.has("defineFacet"));
		const read = t.mock.method(HostExports.prototype, "names");
		const root = await folder(t);
		await mkdir(join(root, "reader"));
		await writeFile(
			join(root, "reader/web.ts"),
			`import { noSuchExport } from "${API}"; export default noSuchExport;`,
		);
		const { plugins } = await discoverPlugins([{ path: root, required: true }], { kinds: ["web"] }, context);
		const hostExports = new RunHostExports(dir, PLUGIN_HOSTS);
		const built = await buildFacet(
			plugins[0]!,
			"web",
			{ hostPackages: KINDS.web.hostPackages, platform: "browser", api: PLUGIN_API, hostExports },
			context,
		);
		if (built.kind !== "failed") assert.fail("the bad import built");
		assert.match(built.errors.join("\n"), /No matching export.*noSuchExport/);
		assert.deepEqual(await hostExports.names(API, "browser"), names);
		assert.equal(read.mock.callCount(), 0, "took the first process's names, no new read");
	});

	it("a failed or dynamic read is never shared; Node keeps its own names", async (t) => {
		const dir = await folder(t);
		const read = t.mock.method(HostExports.prototype, "names");
		for (let i = 0; i < 2; i++) {
			const host = new RunHostExports(dir, PLUGIN_HOSTS);
			assert.equal(await host.names("missing-test-host-package", "browser"), undefined);
			assert.equal(await host.names("react", "browser"), undefined);
			assert.deepEqual(await host.names(API, "node"), new Set(Object.keys(SERVER_MODULES[API])));
		}
		assert.equal(read.mock.callCount(), 6);
		assert.deepEqual(await readdir(dir), []);
	});

	it("separates resolutions, packages and runs and ignores damage", async (t) => {
		const dir = await folder(t);
		const root = await folder(t);
		const first = join(root, "first.mjs");
		const second = join(root, "second.mjs");
		await writeFile(first, "export const one = 1;");
		await writeFile(second, "export const two = 2;");
		const at = { dir: root, conditions: ["source"] };
		const read = t.mock.method(HostExports.prototype, "names");
		const one = new Set(["one"]);
		assert.deepEqual(await new RunHostExports(dir, at).names(first, "browser"), one);
		const [file] = await readdir(dir);
		await writeFile(join(dir, file!), "truncated");
		assert.deepEqual(await new RunHostExports(dir, at).names(first, "browser"), one);
		assert.deepEqual(await new RunHostExports(dir, { ...at, dir }).names(first, "browser"), one);
		assert.deepEqual(await new RunHostExports(dir, { ...at, conditions: [] }).names(first, "browser"), one);
		assert.deepEqual(await new RunHostExports(dir, at).names(second, "browser"), new Set(["two"]));
		assert.deepEqual(await new RunHostExports(await folder(t), at).names(first, "browser"), one);
		assert.equal(read.mock.callCount(), 6);
	});
});
