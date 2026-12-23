// A page build crosses processes through the run's folder only; each process's own memo still checks its inputs at exit.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/chord/context";
import { type BaseBundle, WEB_PREFIX } from "@earendil-works/chord/surfaces";
import { PageBuildMemo } from "../src/api/v1/testing/page-build.ts";
import { WEB_ENTRY } from "../src/install.ts";

const request = {
	entry: WEB_ENTRY,
	platform: "browser",
	prefix: WEB_PREFIX,
	resolution: { conditions: ["source"] },
} as const;

/** A tiny build with a source we can edit without touching the checkout. Each new memo stands for a fresh process. */
async function fixture(t: TestContext) {
	const root = await realpath(await mkdtemp(join(tmpdir(), "page-build-")));
	t.after(() => rm(root, { recursive: true, force: true }));
	const dir = await mkdtemp(join(root, "run-"));
	const input = join(root, "original.ts");
	await writeFile(input, "original");
	const bundle: BaseBundle = {
		hash: "original",
		script: "base.js",
		style: undefined,
		preload: ["extra.js"],
		files: new Map([["extra.js", { mime: "text/javascript", bytes: new Uint8Array([0, 128, 255]) }]]),
		inputs: new Map([[input, createHash("sha256").update("original").digest("hex")]]),
	};
	const build = t.mock.fn(async () => bundle);
	await new PageBuildMemo(dir).base(request, build, context);
	return { dir, input, bundle, build };
}

describe("the test run's page build", () => {
	it("shares the complete build, with a new process's own exit check", async (t) => {
		const { dir, input, bundle, build } = await fixture(t);
		const other = new PageBuildMemo(dir);
		const reused = await other.base(request, build, context);
		assert.equal(build.mock.callCount(), 1, "read the first job's page build");
		assert.deepEqual(reused, bundle);
		assert.deepEqual(other.changedInputs(), []);
		await writeFile(input, "modified");
		assert.deepEqual(other.changedInputs(), [input]);
		await new PageBuildMemo(dir).base(request, build, context);
		assert.equal(build.mock.callCount(), 2, "rebuild after a source edit of the same size");
		await rm(input);
		await new PageBuildMemo(dir).base(request, build, context);
		assert.equal(build.mock.callCount(), 3, "rebuild after a source disappears");
	});

	it("separates prefixes, resolution conditions and runs, and bypasses a different entry or build mode", async (t) => {
		const { dir, input, build } = await fixture(t);
		for (const change of [
			{ prefix: "/other/" },
			{ resolution: { conditions: [] } },
			{ resolution: { ...request.resolution, tsconfig: "custom.json" } },
			{ entry: input },
			{ platform: "sandbox" as const },
		]) {
			const before = build.mock.callCount();
			await new PageBuildMemo(dir).base({ ...request, ...change }, build, context);
			assert.equal(build.mock.callCount(), before + 1, "a different request needs its own build");
		}
		const second = await mkdtemp(join(dir, "second-"));
		await new PageBuildMemo(second).base(request, build, context);
		await new PageBuildMemo(undefined).base(request, build, context);
		assert.equal(build.mock.callCount(), 8);
	});

	it("concurrent first builders leave one complete bundle", async (t) => {
		const { dir, bundle } = await fixture(t);
		const cold = await mkdtemp(join(dir, "cold-"));
		const ready = Promise.withResolvers<void>();
		const started: string[] = [];
		const results = await Promise.all(
			["one", "two"].map((hash) =>
				new PageBuildMemo(cold).base(
					request,
					async () => {
						started.push(hash);
						if (started.length === 2) ready.resolve();
						await ready.promise;
						return { ...bundle, hash };
					},
					context,
				),
			),
		);
		const saved = await new PageBuildMemo(cold).base(request, async () => assert.fail("rebuilt"), context);
		assert.deepEqual(
			saved,
			results.find((result) => result.hash === saved.hash),
		);
	});

	it("ignores damaged entries, never retries a failed build or requires a writable cache", async (t) => {
		const { dir, build } = await fixture(t);
		const files = await readdir(dir);
		assert.equal(files.length, 1);
		await writeFile(join(dir, files[0]!), "truncated");
		const memo = new PageBuildMemo(dir);
		const failure = new Error("failed build");
		const fail = t.mock.fn(async () => {
			throw failure;
		});
		await assert.rejects(memo.base(request, fail, context), failure);
		assert.equal(fail.mock.callCount(), 1);
		await rm(dir, { recursive: true });
		await memo.base(request, build, context);
		assert.equal(build.mock.callCount(), 2);
	});

	it("a closed surface takes no disk hit and starts no child", async (t) => {
		const { dir, build } = await fixture(t);
		const own = withCancel(context);
		const reason = new Error("closed");
		const taking = new PageBuildMemo(dir).base(request, build, own.context);
		own.cancel(reason);
		await assert.rejects(taking, reason);
		assert.equal(build.mock.callCount(), 1);
	});
});
