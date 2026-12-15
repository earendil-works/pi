// Tests of the workers component with a test harness's build memo (decision "A build memo for test harnesses"): two
// components with the same entry and conditions fork from one esbuild build of the worker base, each writing it into its
// own directory and removing only that one at its close; their `built.inputs` are what a build of their own records
// (the kit's restart-needed comparison reads them); an entry outside the memo's directories builds apart.

import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BuildOptions } from "esbuild";
import { describe, expect, it, vi } from "vitest";
import type * as Esbuild from "../../../src/node/esbuild.ts";
import { BuildMemo } from "../../../src/node/surfaces/build-memo.ts";
import { bundleWorkerBase } from "../../../src/node/workers/base.ts";
import type { WorkersBuilt } from "../../../src/node/workers/index.ts";
import { context, ENTRY, fleet, Notes } from "./support.ts";

/** The esbuild builds of the fixture worker's base, counted as they start. */
const builds = vi.hoisted(() => ({ worker: 0 }));

vi.mock("../../../src/node/esbuild.ts", async (original) => {
	const real = await original<typeof Esbuild>();
	const counted = (options: BuildOptions) => {
		const [entry] = Array.isArray(options.entryPoints) ? options.entryPoints : [];
		if (typeof entry === "object" && entry.in === ENTRY) builds.worker++;
		return real.esbuildBuild(options);
	};
	return { ...real, esbuildBuild: counted };
});

/** The checkout (the fixture worker lies in `packages/chord/test/node/fixtures/workers/`), as the support's memo names it. */
const CHECKOUT = realpathSync(join(ENTRY, "..", "..", "..", "..", "..", "..", ".."));

/** A built base's inputs; a failed build fails the test. */
function inputsOf(built: WorkersBuilt): ReadonlyMap<string, string> {
	if (built.kind === "failed") throw built.error;
	return built.inputs;
}

describe("two workers components with one build memo", () => {
	it("fork from one esbuild build, each from its own directory, removed only at its own close", async () => {
		const memo = new BuildMemo({ under: [CHECKOUT] });
		const dir = await mkdtemp(join(tmpdir(), "chord-workers-memo-"));
		const before = builds.worker;
		const a = await fleet({ memo, baseDir: join(dir, "a") });
		const b = await fleet({ memo, baseDir: join(dir, "b") });
		const [builtA, builtB] = await Promise.all([a.workers.build(), b.workers.build()]);
		expect(builds.worker - before).toBe(1);
		expect(inputsOf(builtB)).toBe(inputsOf(builtA));
		const [heldA, heldB] = [
			await a.server.get(Notes, { id: "S1" }, context),
			await b.server.get(Notes, { id: "S1" }, context),
		];
		expect([heldA.label.value, heldB.label.value]).toEqual(["S1 v1", "S1 v1"]);
		expect([existsSync(join(dir, "a", "worker.mjs")), existsSync(join(dir, "b", "worker.mjs"))]).toEqual([
			true,
			true,
		]);
		heldA.release();
		await a.workers.close(context);
		expect(existsSync(join(dir, "a"))).toBe(false);
		expect(existsSync(join(dir, "b", "worker.mjs"))).toBe(true);
		heldB.release();
		// A new address of the second still forks from its directory.
		const later = await b.server.get(Notes, { id: "S2" }, context);
		expect(later.label.value).toBe("S2 v1");
		later.release();
		await b.workers.close(context);
		expect(existsSync(join(dir, "b"))).toBe(false);
		expect(builds.worker - before).toBe(1);
		// What a build of its own records: the restart-needed comparison sees the same files and hashes.
		expect(inputsOf(builtA)).toEqual((await bundleWorkerBase({ entry: ENTRY, conditions: ["source"] })).inputs);
		await rm(dir, { recursive: true, force: true });
	});

	it("build apart for an entry outside the memo's directories", async () => {
		const elsewhere = await mkdtemp(join(tmpdir(), "chord-workers-elsewhere-"));
		const before = builds.worker;
		const outside = new BuildMemo({ under: [elsewhere] });
		const [a, b] = [await fleet({ memo: outside }), await fleet({ memo: outside })];
		await Promise.all([a.workers.build(), b.workers.build()]);
		expect(builds.worker - before).toBe(2);
		await rm(elsewhere, { recursive: true, force: true });
	});
});
