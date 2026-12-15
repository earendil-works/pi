// Tests of the workers component with a test harness's build memo (decision "A build memo for test harnesses"): two
// components with the same entry and conditions fork from one esbuild build of the worker base, each writing it into its
// own directory and removing only that one at its close (also with parallel first forks and a cleaner's removal); their
// `built.inputs` are what a build of their own records, and both restart-needed comparisons see an edit; conditions
// spelled differently share a build, other conditions build apart; a closed component stops waiting for another's
// build it joined (also one settling in the turn of the close), and a failed build is retried once for the others; an entry outside the memo's
// directories, also through a link, builds apart. The entry is esbuild's to resolve, with a memo and without: `worker`
// and `worker/` are a sibling file and a directory's index, a package specifier and a relative path build as
// `bundleWorkerBase` builds them.

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import type { BuildOptions } from "esbuild";
import { describe, expect, it, vi } from "vitest";
import { createHost } from "../../../src/host/index.ts";
import type * as Esbuild from "../../../src/node/esbuild.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { BuildMemo } from "../../../src/node/surfaces/build-memo.ts";
import { conditionsOf } from "../../../src/node/surfaces/bundle.ts";
import { bundleWorkerBase, type WorkerBundle } from "../../../src/node/workers/base.ts";
import { createWorkers, type WorkersBuilt } from "../../../src/node/workers/index.ts";
import { CHECKOUT, context, ENTRY, type Fleet, fleet, Notes, Server, Session, type TestPrincipal } from "./support.ts";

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

/** A built base's inputs; a failed build fails the test. */
function inputsOf(built: WorkersBuilt): ReadonlyMap<string, string> {
	if (built.kind === "failed") throw built.error;
	return built.inputs;
}

/** A new temporary directory (a real path: the config's `TMPDIR` is one). */
const temporary = () => mkdtemp(join(tmpdir(), "chord-workers-memo-"));

/** A worker entry importing the fixture worker, printing `which` at each fork. */
const printing = (which: string) => `import ${JSON.stringify(ENTRY)};\nconsole.log(${JSON.stringify(which)});\n`;

/** What a fleet's worker printed at its fork, and its base's inputs; the fleet closed after. */
async function forked(
	f: Fleet,
): Promise<{ readonly output: readonly string[]; readonly inputs: ReadonlyMap<string, string> }> {
	const inputs = inputsOf(await f.workers.build());
	(await f.server.get(Notes, { id: "S1" }, context)).release();
	await f.workers.close(context);
	return { output: f.output, inputs };
}

/**
 * The base a workers component builds for `entry` with `execArgv`: with `memo`, or with none at all (the fleet's own
 * memo aside), as an app's production server builds it.
 */
async function builtBy(
	entry: string,
	execArgv: readonly string[],
	memo?: BuildMemo,
): Promise<ReadonlyMap<string, string>> {
	const { plugins } = await fleet();
	const host = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
	const workers = createWorkers(
		host,
		Session,
		{
			kind: "worker",
			entry,
			execArgv,
			...(memo === undefined ? {} : { memo }),
			plugins,
			store: undefined,
			authorize: () => true,
			start: () => null,
			principal: () => ({ kind: "worker" as const, id: "s" }),
			lock: () => entry,
			onError: () => {},
		},
		context,
	);
	try {
		return inputsOf(await workers.build());
	} finally {
		await workers.close(context);
		await host.close(context);
	}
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
	it("a link out of the memo's directories is no way in: a directory link and a file link build every time", async () => {
		const [root, outside] = [await temporary(), await temporary()];
		const source = join(outside, "copy.ts");
		await writeFile(source, printing("outside v1"));
		await symlink(outside, join(root, "linked"), "dir");
		await symlink(source, join(root, "worker.ts"), "file");
		const memo = new BuildMemo({ under: [root] });
		for (const entry of [join(root, "linked", "copy.ts"), join(root, "worker.ts")]) {
			await writeFile(source, printing("outside v1"));
			const first = await forked(await fleet({ memo, entry }));
			expect(first.inputs.has(source)).toBe(true);
			await writeFile(source, printing("outside v2"));
			const second = await forked(await fleet({ memo, entry }));
			expect(second.inputs).not.toBe(first.inputs);
			expect(second.inputs.get(source)).toBe(contentHash(Buffer.from(printing("outside v2"))));
			expect(second.output).toContain("session|S1 outside v2");
		}
		expect(memo.changedInputs()).toEqual([]);
		await rm(root, { recursive: true, force: true });
		await rm(outside, { recursive: true, force: true });
	});

	it("a closed component stops waiting for another's build; after that build failed, the others share one retry", async () => {
		const memo = new BuildMemo({ under: [dirname(ENTRY)] });
		const [a, b, c] = [await fleet({ memo }), await fleet({ memo }), await fleet({ memo })];
		const [started, owner] = [Promise.withResolvers<void>(), Promise.withResolvers<WorkerBundle>()];
		const build = () => {
			started.resolve();
			return owner.promise;
		};
		const owned = memo.workerBase({ entry: ENTRY, conditions: ["source"] }, build, context);
		// The owner's build runs before the components look: each of them joins it.
		await started.promise;
		// Each component joins it in the turn it asks (the memo's admission is synchronous).
		const joiners = [a.workers.build(), b.workers.build(), c.workers.build()];
		const before = builds.worker;
		await a.workers.close(context);
		expect(await joiners[0]).toMatchObject({ kind: "failed", error: { code: "released" } });
		expect([b.workers.built, c.workers.built]).toEqual([undefined, undefined]);
		owner.reject(new Error("the owner's build failed"));
		await expect(owned).rejects.toThrow("the owner's build failed");
		expect(inputsOf(await joiners[1]!)).toBe(inputsOf(await joiners[2]!));
		expect(builds.worker - before).toBe(1);
		expect(memo.changedInputs()).toEqual([]);
	});

	// Astra, round 3: the memo's admission ran after a turn of file system calls, so a lookup asked before the close found
	// the owner's build already kept and answered it.
	it("a component closed while it waits for another's build fails, also when that build settles in the same turn", async () => {
		const memo = new BuildMemo({ under: [dirname(ENTRY)] });
		const f = await fleet({ memo });
		const request = { entry: ENTRY, conditions: ["source"] };
		const bundle = await bundleWorkerBase(request);
		const [started, finish] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const build = async () => {
			started.resolve();
			await finish.promise;
			return bundle;
		};
		const owned = memo.workerBase(request, build, context);
		await started.promise;
		const pending = f.workers.build();
		await f.workers.close(context);
		finish.resolve();
		expect(await owned).toBe(bundle);
		expect((await pending).kind).toBe("failed");
	});

	it("parallel first forks; a directory a cleaner removed is written again while the other component closes", async () => {
		const memo = new BuildMemo({ under: [dirname(ENTRY)] });
		const dir = await temporary();
		const [a, b] = [await fleet({ memo, baseDir: join(dir, "a") }), await fleet({ memo, baseDir: join(dir, "b") })];
		const first = await Promise.all(
			[a, b].flatMap((f) => ["1", "2"].map((id) => f.server.get(Notes, { id }, context))),
		);
		expect(first.map((held) => held.label.value)).toEqual(["1 v1", "2 v1", "1 v1", "2 v1"]);
		for (const held of first) held.release();
		await rm(join(dir, "b"), { recursive: true });
		const [, held] = await Promise.all([a.workers.close(context), b.server.get(Notes, { id: "3" }, context)]);
		expect(held.label.value).toBe("3 v1");
		expect(existsSync(join(dir, "a"))).toBe(false);
		expect(existsSync(join(dir, "b", "worker.mjs"))).toBe(true);
		held.release();
		await b.workers.close(context);
		expect(existsSync(join(dir, "b"))).toBe(false);
		await rm(dir, { recursive: true, force: true });
	});

	it("both components' restart-needed comparisons see an edit of the kept input, also one watching after it", async () => {
		const root = await temporary();
		const entry = join(root, "worker.ts");
		await writeFile(entry, printing("v1"));
		const memo = new BuildMemo({ under: [root] });
		const [a, b] = [await fleet({ memo, entry }), await fleet({ memo, entry })];
		const record = inputsOf(await a.workers.build());
		await a.plugins.watchBase(record);
		await writeFile(entry, printing("v2"));
		const late = inputsOf(await b.workers.build());
		expect(late).toBe(record);
		await b.plugins.watchBase(late);
		for (const f of [a, b]) expect(await f.plugins.changedBase(context)).toEqual([entry]);
		expect(memo.changedInputs()).toEqual([entry]);
		await writeFile(entry, printing("v1"));
		for (const f of [a, b]) expect(await f.plugins.changedBase(context)).toEqual([]);
		expect(memo.changedInputs()).toEqual([]);
		await rm(root, { recursive: true, force: true });
	});

	it("conditions spelled differently share a build; other conditions build apart", async () => {
		const root = await temporary();
		const entry = join(root, "entry.ts");
		await writeFile(entry, 'import "#dep";\n');
		const imports = { "#dep": { source: "./source.ts", default: "./default.ts" } };
		await writeFile(join(root, "package.json"), JSON.stringify({ name: "fixture", imports }));
		for (const name of ["source", "default"]) await writeFile(join(root, `${name}.ts`), `console.log("${name}");\n`);
		const memo = new BuildMemo({ under: [root] });
		const [short, long, none] = await Promise.all([
			builtBy(entry, ["-C", "source"], memo),
			builtBy(entry, ["--conditions=source", "--no-warnings"], memo),
			builtBy(entry, [], memo),
		]);
		expect(long).toBe(short);
		expect(short.has(join(root, "source.ts"))).toBe(true);
		expect(none.has(join(root, "default.ts"))).toBe(true);
		await rm(root, { recursive: true, force: true });
	});
});

describe("the entry is esbuild's to resolve, with a memo and without", () => {
	it("`worker` and `worker/` fork their own entries: the sibling file and the directory's index", async () => {
		const root = await temporary();
		const entry = join(root, "worker");
		await mkdir(entry);
		await writeFile(`${entry}.ts`, printing("sibling"));
		await writeFile(join(entry, "index.ts"), printing("directory"));
		for (const memo of [new BuildMemo({ under: [root] }), undefined]) {
			const sibling = await forked(await fleet({ entry, ...(memo === undefined ? {} : { memo }) }));
			const directory = await forked(
				await fleet({ entry: `${entry}${sep}`, ...(memo === undefined ? {} : { memo }) }),
			);
			expect(sibling.output).toContain("session|S1 sibling");
			expect(directory.output).toContain("session|S1 directory");
			expect(directory.inputs).not.toBe(sibling.inputs);
		}
		await rm(root, { recursive: true, force: true });
	});

	it("without a memo, a package specifier, a directory's trailing separator and a relative path build as bundleWorkerBase does", async () => {
		const root = await temporary();
		const entry = join(root, "worker");
		await mkdir(entry);
		await writeFile(`${entry}.ts`, 'console.log("sibling");\n');
		await writeFile(join(entry, "index.ts"), 'console.log("directory");\n');
		const cases = [
			{ entry: "@earendil-works/chord/workers/child", execArgv: ["--conditions=source"] },
			{ entry: `${entry}${sep}`, execArgv: [] },
			{ entry: relative(process.cwd(), ENTRY), execArgv: ["--conditions=source"] },
		];
		for (const each of cases) {
			const own = await bundleWorkerBase({ entry: each.entry, conditions: conditionsOf(each.execArgv) });
			expect(await builtBy(each.entry, each.execArgv)).toEqual(own.inputs);
		}
		await rm(root, { recursive: true, force: true });
	});
});
