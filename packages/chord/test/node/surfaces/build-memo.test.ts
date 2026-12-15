// Tests of the build memo for test harnesses (ERNDL-1586, `src/node/surfaces/build-memo.ts`): a base bundle kept for
// the life of the process by its request, under the harness's contract that the memo's directories do not change
// meanwhile:
// - what it keeps: one build for repeated lookups; an entry outside its directories built every time, also one reached
//   through a link out of them, and one naming a directory (a trailing separator: esbuild takes its index); one under a
//   directory whose name begins with two dots kept and guarded; a base bundle's type whichever build made it; each part
//   of the request (prefix, platform, conditions, tsconfig) kept apart;
// - the contract: an edit to an input during the process is not seen (the kept base comes back, by design), and
//   `changedInputs` names the edited file (a gone one too; nothing under node_modules; nothing when nothing changed);
// - builds under way: one build for concurrent lookups, one for the joiners of a rejected build (each joining it in
//   the turn it asks), failures never kept, a joiner's wait ended by its own context while the owner's build is kept;
// - worker bases: kept for their entry and conditions (each set apart), an entry outside its directories built every
//   time, also one reached through a link out of them (a directory link, a file link), and any entry that names no file
//   (a directory, a package specifier, a path missing its extension), and a relative entry (esbuild resolves it against
//   the working directory it saved when it loaded, also after a `chdir`; a relative page entry's build starts at once,
//   in the caller's working directory), and an entry not normalized (a `..` after a link, a `.`, a doubled separator);
//   failures never kept, concurrent lookups one
//   build, the kept bundle served after an input's edit and `changedInputs` naming it;
// - retention: a dropped memo is collected with its kept bases and worker bases, a real worker base with its files and
//   the handles written from it.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, expectTypeOf, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { BuildMemo, type BundleRequest } from "../../../src/node/surfaces/build-memo.ts";
import { type BaseBundle, buildBase } from "../../../src/node/surfaces/bundle.ts";
import { WEB_PREFIX } from "../../../src/node/surfaces/index.ts";
import {
	bundleWorkerBase,
	type WorkerBaseRequest,
	type WorkerBundle,
	workerBaseOf,
} from "../../../src/node/workers/base.ts";
import { expectCollected } from "../../support.ts";
import { tempRoot, writeFiles } from "../plugins/support.ts";

const execFileAsync = promisify(execFile);

/** A base bundle of `files`' texts as they are now, each recorded as an input it read: a build without esbuild. */
async function readingBuild(...files: string[]): Promise<BaseBundle> {
	const texts: string[] = [];
	const inputs = new Map<string, string>();
	for (const file of files) {
		const text = await readFile(file, "utf8");
		texts.push(text);
		inputs.set(file, createHash("sha256").update(text).digest("hex"));
	}
	const script = texts.join("\n");
	return {
		hash: createHash("sha256").update(script).digest("hex"),
		script,
		style: undefined,
		preload: [],
		files: new Map(),
		inputs,
	};
}

/** A request for the entry `entry`. */
const requestOf = (entry: string): BundleRequest => ({
	entry,
	platform: "browser",
	prefix: WEB_PREFIX,
	resolution: { conditions: [] },
});

/**
 * A memo over a new root holding `files`, its `page.ts` the entry, and a lookup that counts its builds, each of which
 * reads `page.ts` and the files `reads` names.
 */
async function memoOver(files: Readonly<Record<string, string>>, reads: readonly string[] = []) {
	const root = await tempRoot();
	await writeFiles(root, files);
	const memo = new BuildMemo({ under: [root] });
	const request = requestOf(join(root, "page.ts"));
	let builds = 0;
	const build = () => {
		builds++;
		return readingBuild(request.entry, ...reads.map((file) => join(root, file)));
	};
	const base = (asked: BundleRequest = request) => memo.base(asked, build, context);
	return { root, memo, request, base, build, builds: () => builds };
}

describe("what the memo keeps", () => {
	it("keeps a base for its request: repeated lookups build once", async () => {
		const t = await memoOver({ "page.ts": "one" });
		const first = await t.base();
		expect(await t.base()).toBe(first);
		expect(await t.base()).toBe(first);
		expect(t.builds()).toBe(1);
	});

	it("builds an entry outside its directories every time", async () => {
		const [root, elsewhere] = [await tempRoot(), await tempRoot()];
		await writeFile(join(root, "page.ts"), "x");
		const memo = new BuildMemo({ under: [elsewhere] });
		let builds = 0;
		const build = () => {
			builds++;
			return readingBuild(join(root, "page.ts"));
		};
		await memo.base(requestOf(join(root, "page.ts")), build, context);
		await memo.base(requestOf(join(root, "page.ts")), build, context);
		expect(builds).toBe(2);
	});

	it("keeps an entry under a directory whose name begins with two dots (a name, not a `..` component)", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "..generated/page.ts": "one" });
		const memo = new BuildMemo({ under: [root] });
		const entry = join(root, "..generated", "page.ts");
		let builds = 0;
		const build = () => {
			builds++;
			return readingBuild(entry);
		};
		const first = await memo.base(requestOf(entry), build, context);
		expect(await memo.base(requestOf(entry), build, context)).toBe(first);
		expect(builds).toBe(1);
		await writeFile(entry, "two");
		expect(memo.changedInputs()).toEqual([entry]);
	});

	// Astra, ERNDL-1588 round 1: the directory itself, spelled with a trailing separator (esbuild resolves its
	// index.ts): no file by that path, so built every time.
	it("builds a base whose entry names one of its directories itself every time", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "index.ts"), 'console.log("page");');
		const memo = new BuildMemo({ under: [root] });
		const request = requestOf(`${root}${sep}`);
		let builds = 0;
		const fresh = () => {
			builds++;
			return buildBase(request.entry, request.platform, request.prefix, request.resolution, context);
		};
		const first = await memo.base(request, fresh, context);
		expect(await memo.base(request, fresh, context)).not.toBe(first);
		expect(builds).toBe(2);
		await writeFile(join(root, "index.ts"), 'console.log("edit");');
		expect(memo.changedInputs()).toEqual([]);
	});

	it("builds a base whose entry is reached through a link out of its directories every time", async () => {
		const [root, outside] = [await tempRoot(), await tempRoot()];
		await writeFile(join(outside, "page.ts"), "outside");
		await symlink(outside, join(root, "linked"), "dir");
		const memo = new BuildMemo({ under: [root] });
		const entry = join(root, "linked", "page.ts");
		let builds = 0;
		const build = () => {
			builds++;
			return readingBuild(entry);
		};
		const first = await memo.base(requestOf(entry), build, context);
		expect(await memo.base(requestOf(entry), build, context)).not.toBe(first);
		expect(builds).toBe(2);
		expect(memo.changedInputs()).toEqual([]);
	});

	it("types a lookup's result as a base bundle, whichever caller's build made it", () => {
		expectTypeOf<BuildMemo["base"]>().returns.toEqualTypeOf<Promise<BaseBundle>>();
		expectTypeOf<BuildMemo["base"]>().parameter(1).toEqualTypeOf<() => Promise<BaseBundle>>();
	});

	it("keeps each prefix, platform, set of conditions and tsconfig apart", async () => {
		const t = await memoOver({ "page.ts": "one" });
		const requests: BundleRequest[] = [
			t.request,
			{ ...t.request, prefix: "/elsewhere/" },
			{ ...t.request, platform: "sandbox" },
			{ ...t.request, resolution: { conditions: ["special"] } },
			{ ...t.request, resolution: { conditions: [], tsconfig: join(t.root, "tsconfig.json") } },
		];
		for (const request of requests) await t.base(request);
		for (const request of requests) await t.base(request);
		expect(t.builds()).toBe(requests.length);
	});
});

describe("the contract: the memo's directories do not change during the process", () => {
	it("serves the kept base after an input's edit, by design; changedInputs names the file", async () => {
		const root = await tempRoot();
		await writeFiles(root, {
			"page.ts": 'import { v } from "./v.ts"; console.log(v);',
			"v.ts": 'export const v = "one";',
		});
		const memo = new BuildMemo({ under: [root] });
		const request = requestOf(join(root, "page.ts"));
		const fresh = () => buildBase(request.entry, request.platform, request.prefix, request.resolution, context);
		const kept = await memo.base(request, fresh, context);
		expect(memo.changedInputs()).toEqual([]);
		await writeFile(join(root, "v.ts"), 'export const v = "two";');
		expect((await fresh()).hash).not.toBe(kept.hash);
		expect(await memo.base(request, fresh, context)).toBe(kept);
		expect(memo.changedInputs()).toEqual([join(root, "v.ts")]);
	});

	it("names a gone input as changed", async () => {
		const t = await memoOver({ "page.ts": "one", "v.ts": "v" }, ["v.ts"]);
		await t.base();
		await rm(join(t.root, "v.ts"));
		expect(t.memo.changedInputs()).toEqual([join(t.root, "v.ts")]);
	});

	it("names no input under node_modules (packages change by an install, not an edit)", async () => {
		const t = await memoOver({ "page.ts": "one", "node_modules/dep/index.js": "old" }, ["node_modules/dep/index.js"]);
		await t.base();
		await writeFile(join(t.root, "node_modules", "dep", "index.js"), "new");
		expect(t.memo.changedInputs()).toEqual([]);
	});

	it("names nothing of a build under way or one that failed", async () => {
		const t = await memoOver({ "page.ts": "one" });
		await expect(t.memo.base(t.request, async () => Promise.reject(new Error("failed")), context)).rejects.toThrow(
			"failed",
		);
		const read = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const building = t.memo.base(
			t.request,
			async () => {
				const built = await t.build();
				read.resolve();
				await finish.promise;
				return built;
			},
			context,
		);
		await read.promise;
		await writeFile(join(t.root, "page.ts"), "two");
		expect(t.memo.changedInputs()).toEqual([]);
		finish.resolve();
		await building;
		expect(t.memo.changedInputs()).toEqual([join(t.root, "page.ts")]);
	});
});

describe("builds under way", () => {
	it("runs one build for three concurrent lookups", async () => {
		const t = await memoOver({ "page.ts": "one" });
		const results = await Promise.all([t.base(), t.base(), t.base()]);
		expect(t.builds()).toBe(1);
		for (const result of results) expect(result).toBe(results[0]);
	});

	it("runs one build for the joiners of a build that rejected (its owner's context ended)", async () => {
		const t = await memoOver({ "page.ts": "one" });
		const started = Promise.withResolvers<void>();
		const fail = Promise.withResolvers<void>();
		const owner = t.memo.base(
			t.request,
			async () => {
				started.resolve();
				await fail.promise;
				throw new Error("the owner's context ended");
			},
			context,
		);
		await started.promise;
		// Each lookup joins the owner's build in the turn it is asked.
		const joiners = [t.base(), t.base(), t.base()];
		fail.resolve();
		await expect(owner).rejects.toThrow("the owner's context ended");
		const results = await Promise.all(joiners);
		expect(t.builds()).toBe(1);
		for (const result of results) expect(result).toBe(results[0]);
	});

	it("keeps no base whose build rejected", async () => {
		const t = await memoOver({ "page.ts": "one" });
		let builds = 0;
		const failing = async () => {
			builds++;
			throw new Error("broken");
		};
		await expect(t.memo.base(t.request, failing, context)).rejects.toThrow("broken");
		await expect(t.memo.base(t.request, failing, context)).rejects.toThrow("broken");
		expect(builds).toBe(2);
		await t.base();
		expect(t.builds()).toBe(1);
	});

	it("ends a joiner's wait with its own context; the owner's build goes on and is kept", async () => {
		const t = await memoOver({ "page.ts": "one" });
		const started = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const owner = t.memo.base(
			t.request,
			async () => {
				started.resolve();
				await finish.promise;
				return t.build();
			},
			context,
		);
		await started.promise;
		const ended = new AbortController();
		const joiner = t.memo.base(t.request, t.build, withAbortSignal(ended.signal, context));
		ended.abort(new Error("the joiner closed"));
		await expect(joiner).rejects.toThrow();
		finish.resolve();
		expect(await t.base()).toBe(await owner);
		expect(t.builds()).toBe(1);
	});
});

describe("worker bases", () => {
	/** A memo over a new root holding a worker entry importing `v.ts`, and a lookup counting its esbuild builds. */
	async function workerMemo() {
		const root = await tempRoot();
		await writeFiles(root, {
			"worker.ts": 'import { v } from "./v.ts";\nconsole.log(v);\n',
			"v.ts": 'export const v = "one";\n',
		});
		const memo = new BuildMemo({ under: [root] });
		const request: WorkerBaseRequest = { entry: join(root, "worker.ts"), conditions: [] };
		let builds = 0;
		const build = (asked: WorkerBaseRequest) => () => {
			builds++;
			return bundleWorkerBase(asked);
		};
		const base = (asked: WorkerBaseRequest = request) => memo.workerBase(asked, build(asked), context);
		return { root, memo, request, base, builds: () => builds };
	}

	it("keeps a worker base for its entry and conditions: repeated and concurrent lookups build once", async () => {
		const t = await workerMemo();
		const results = await Promise.all([t.base(), t.base()]);
		expect(results[1]).toBe(results[0]);
		expect(await t.base()).toBe(results[0]);
		expect(t.builds()).toBe(1);
		const special = { ...t.request, conditions: ["special"] };
		expect(await t.base(special)).not.toBe(results[0]);
		expect(await t.base(special)).toBe(await t.base(special));
		expect(t.builds()).toBe(2);
	});

	it("builds a worker entry outside its directories every time", async () => {
		const t = await workerMemo();
		const other = new BuildMemo({ under: [await tempRoot()] });
		const build = () => bundleWorkerBase(t.request);
		const first = await other.workerBase(t.request, build, context);
		expect(await other.workerBase(t.request, build, context)).not.toBe(first);
		expect(other.changedInputs()).toEqual([]);
	});

	it("keeps no worker base whose build rejected", async () => {
		const t = await workerMemo();
		const failing = async (): Promise<WorkerBundle> => {
			throw new Error("broken");
		};
		await expect(t.memo.workerBase(t.request, failing, context)).rejects.toThrow("broken");
		await t.base();
		expect(t.builds()).toBe(1);
	});

	it("builds an entry reached through a link out of its directories every time: a directory link, a file link", async () => {
		const t = await workerMemo();
		const outside = await tempRoot();
		await writeFiles(outside, { "copy.ts": 'console.log("outside");\n' });
		await symlink(outside, join(t.root, "linked"), "dir");
		await symlink(join(outside, "copy.ts"), join(t.root, "file.ts"), "file");
		for (const entry of [join(t.root, "linked", "copy.ts"), join(t.root, "file.ts")]) {
			const first = await t.base({ entry, conditions: [] });
			expect(first.inputs.has(join(outside, "copy.ts"))).toBe(true);
			expect(await t.base({ entry, conditions: [] })).not.toBe(first);
		}
		expect(t.builds()).toBe(4);
		expect(t.memo.changedInputs()).toEqual([]);
	});

	it("builds an entry that names no file every time: a directory, a package specifier, a path missing its extension", async () => {
		const t = await workerMemo();
		await mkdir(join(t.root, "dir"));
		await writeFiles(t.root, { "dir/index.ts": 'console.log("index");\n' });
		const entries = [join(t.root, "dir"), `${join(t.root, "dir")}${sep}`, join(t.root, "worker")];
		for (const entry of entries) {
			const first = await t.base({ entry, conditions: [] });
			expect(await t.base({ entry, conditions: [] })).not.toBe(first);
		}
		const specifier = { entry: "@earendil-works/chord/workers/child", conditions: ["source"] };
		const first = await t.base(specifier);
		expect(await t.base(specifier)).not.toBe(first);
		expect(t.builds()).toBe(entries.length * 2 + 2);
		expect(t.memo.changedInputs()).toEqual([]);
	});

	// Astra, round 2: esbuild resolves a relative entry against the working directory it saved when it loaded, which a
	// `chdir` since makes another file than the one this process's working directory names.
	it("builds a relative entry every time", async () => {
		const t = await workerMemo();
		const spelled = { ...t.request, entry: relative(process.cwd(), t.request.entry) };
		const first = await t.base(spelled);
		expect(await t.base(spelled)).not.toBe(first);
		expect(t.builds()).toBe(2);
	});

	it("builds a relative entry every time, also after a chdir since esbuild loaded (another file than cwd names)", async () => {
		const outside = await tempRoot();
		const child = fileURLToPath(new URL("../fixtures/memo/relative-entry.ts", import.meta.url));
		const { stdout } = await execFileAsync(process.execPath, ["--conditions=source", "--no-warnings", child], {
			cwd: outside,
		});
		expect(JSON.parse(stdout)).toEqual({ same: true, kept: [] });
	});

	// Astra, round 3: the memo's admission is synchronous, so a bypassed build starts in the turn it was asked, in the
	// working directory the caller had then.
	it("starts a relative page entry's build at once, in the caller's working directory, as without a memo", async () => {
		const root = await tempRoot();
		const child = fileURLToPath(new URL("../fixtures/memo/page-cwd.ts", import.meta.url));
		const { stdout } = await execFileAsync(process.execPath, ["--conditions=source", "--no-warnings", child], {
			cwd: root,
		});
		const read = JSON.parse(stdout) as { without: string[]; withMemo: string[] };
		expect(read.withMemo).toEqual(read.without);
		expect(read.without).toEqual([expect.stringMatching(/first-[^/]+\/page\.ts$/)]);
	});

	// Astra, round 3: esbuild drops a `..` after a link lexically while the kernel follows the link, so the memo's real
	// path would be another file than the one the build reads.
	it("builds an entry not normalized every time: a `..` after a link, a `.`, a doubled separator", async () => {
		const [root, outside] = [await tempRoot(), await tempRoot()];
		await mkdir(join(root, "nested"));
		await writeFiles(root, { "main.ts": 'console.log("checkout");\n' });
		await writeFiles(outside, { "main.ts": 'console.log("outside");\n' });
		await symlink(join(root, "nested"), join(outside, "linked"), "dir");
		const memo = new BuildMemo({ under: [root] });
		const linked = `${outside}${sep}linked${sep}..${sep}main.ts`;
		const page = (entry: string) =>
			memo.base(
				requestOf(entry),
				() => buildBase(entry, "browser", WEB_PREFIX, { conditions: [] }, context),
				context,
			);
		const worker = (entry: string) =>
			memo.workerBase({ entry, conditions: [] }, () => bundleWorkerBase({ entry, conditions: [] }), context);
		const firstPage = await page(linked);
		const firstWorker = await worker(linked);
		expect(firstPage.inputs.has(join(outside, "main.ts"))).toBe(true);
		expect(firstWorker.inputs.has(join(outside, "main.ts"))).toBe(true);
		await writeFile(join(outside, "main.ts"), 'console.log("outside, edited");\n');
		const edited = contentHash(Buffer.from('console.log("outside, edited");\n'));
		expect((await page(linked)).inputs.get(join(outside, "main.ts"))).toBe(edited);
		expect((await worker(linked)).inputs.get(join(outside, "main.ts"))).toBe(edited);
		for (const entry of [`${root}${sep}.${sep}main.ts`, `${root}${sep}${sep}main.ts`]) {
			expect(await worker(entry)).not.toBe(await worker(entry));
		}
		expect(memo.changedInputs()).toEqual([]);
	});

	it("serves the kept worker base after an input's edit, by design; changedInputs names the file", async () => {
		const t = await workerMemo();
		const kept = await t.base();
		expect(t.memo.changedInputs()).toEqual([]);
		await writeFile(join(t.root, "v.ts"), 'export const v = "two";\n');
		expect(await t.base()).toBe(kept);
		expect(t.builds()).toBe(1);
		expect(t.memo.changedInputs()).toEqual([join(t.root, "v.ts")]);
	});
});

describe("retention", () => {
	it("collects a dropped memo with its kept bases and worker bases", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "page.ts"), "x");
		/** A memo holding one kept base and one kept worker base, known only by weak references. */
		const kept = async () => {
			const memo = new BuildMemo({ under: [root] });
			const built = await memo.base(
				requestOf(join(root, "page.ts")),
				() => readingBuild(join(root, "page.ts")),
				context,
			);
			const worker = await memo.workerBase(
				{ entry: join(root, "page.ts"), conditions: [] },
				async () => ({ files: [], inputs: new Map() }),
				context,
			);
			return [new WeakRef(memo), new WeakRef(built), new WeakRef(worker)];
		};
		await expectCollected(...(await kept()));
	});

	it("collects a real worker base, its files and the handles written from it, with the memo", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "worker.ts"), 'console.log("worker");\n');
		const request: WorkerBaseRequest = { entry: join(root, "worker.ts"), conditions: [] };
		/** A memo, its kept worker base and a handle that wrote and removed its files, known only by weak references. */
		const kept = async () => {
			const memo = new BuildMemo({ under: [root] });
			const bundle = await memo.workerBase(request, () => bundleWorkerBase(request), context);
			const handle = workerBaseOf(bundle);
			handle.file();
			handle.remove();
			return [memo, bundle, bundle.files, bundle.inputs, bundle.files[0]!.contents, handle].map(
				(x) => new WeakRef(x),
			);
		};
		await expectCollected(...(await kept()));
	});
});
