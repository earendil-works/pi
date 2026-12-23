// Only fresh test servers share compiled facet code. Their hosts and evaluations are still their own.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { CodeCache, createPluginRuntime } from "@earendil-works/chord/plugins";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { manifestOf, onlyBuiltIns } from "./support.ts";
import { eventually } from "./until.ts";

describe("compiled server facets", () => {
	it("shares a run's code across fresh servers, never with a caller's data directory", async (t) => {
		const compile = CodeCache.prototype.compile;
		const spy = t.mock.method(CodeCache.prototype, "compile");
		// A unique plugin folder: no concurrent job can evict this facet with another build of its own.
		const plugin = await mkdtemp(join(tmpdir(), "test-code-"));
		t.after(() => rm(plugin, { recursive: true, force: true }));
		await writeFile(join(plugin, "plugin.json"), manifestOf("example.code"));
		await writeFile(join(plugin, "server.ts"), "export default { setup() {} };");
		const options = { leaveOut: onlyBuiltIns(), plugins: [plugin] };
		const first = await testServer(options, context);
		try {
			const call = spy.mock.calls[0]!;
			// node:test gives a method spy its receiver as unknown.
			const cache = call.this as CodeCache;
			// Chord writes compiled code in the background. Wait for this facet's publication, not for a delay.
			await eventually(() => compile.call(cache, ...call.arguments).cached, Boolean);
		} finally {
			await first.close(context);
		}
		const second = await testServer(options, context);
		try {
			assert.equal(spy.mock.calls.at(-1)?.result?.cached, true, "a fresh server used the run's compiled code");
		} finally {
			await second.close(context);
		}
		const dataDir = await mkdtemp(join(tmpdir(), "private-code-"));
		const own = await testServer({ ...options, dataDir }, context);
		try {
			assert.equal(spy.mock.calls.at(-1)?.result?.cached, false, "a caller's data directory kept its own cache");
		} finally {
			await own.close(context);
		}
	});

	it("recompiles after a truncated entry or one made with incompatible V8 flags", async (t) => {
		// A cache under test has a directory of its own: never damage another job's code.
		const root = await mkdtemp(join(tmpdir(), "code-cache-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		// As at server start: disable V8's in-memory cache, or it can answer before checking the bytes on disk.
		createPluginRuntime();
		const cache = new CodeCache(root);
		const source = "(() => 42)()";
		const digest = createHash("sha256").update(source).digest("hex");
		const facet = ["probe", "server", digest] as const;
		const compile = () => cache.compile(source, "probe.js", ...facet);
		const first = compile();
		assert.equal(first.script.runInThisContext(), 42);
		cache.keep(first, ...facet);
		await eventually(() => compile().cached, Boolean);
		const file = join(root, (await readdir(root))[0]!, digest);
		const foreign = execFileSync(process.execPath, [
			"--no-lazy",
			"-e",
			'process.stdout.write(new (require("node:vm").Script)(process.argv[1]).createCachedData())',
			source,
		]);
		for (const bytes of [foreign.subarray(0, 4), foreign]) {
			await writeFile(file, bytes);
			const fresh = compile();
			assert.equal(fresh.cached, false);
			assert.equal(fresh.script.runInThisContext(), 42);
		}
	});
});
