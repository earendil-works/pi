// Tests of the plugins component (slice 7c §4, §5, §7): per plugin at startup and reload (a failing build, evaluation,
// setup; unchanged plugins untouched; added and removed plugins; the closure rule through builds), `rollout` (order,
// stopping at a rejecting step, marks), `apply` (one at a time, a queued caller leaving), installs through the
// component, the app's API and required roots (slice 12), what keeps builds current (copied contracts, removed plugins,
// changes and discoveries during builds, builds that overlap, replaced directories; ERNDL-1292), GC over 200 reloads,
// and end to end a server and a worker loading plugin directories, an edit rolled out, a broken edit kept old on both
// hosts.

import { EventEmitter, getEventListeners } from "node:events";
import type * as Fs from "node:fs";
import {
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import type * as FsPromises from "node:fs/promises";
import { realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { hostKind, int, local, method, remote, str } from "../../../src/contracts/index.ts";
import { createHost, defineFacet, type Host, type ReloadReport } from "../../../src/host/index.ts";
import type { ChordHost } from "../../../src/host/internal.ts";
import { memoryLinkPair } from "../../../src/link/index.ts";
import { ContentReads } from "../../../src/node/files/content-reads.ts";
import type * as Build from "../../../src/node/plugins/build.ts";
import {
	createPluginRuntime,
	createPlugins,
	type Discovery,
	type KindDefinition,
	type PluginChoice,
	type PluginError,
	type PluginRoot,
	type Plugins,
	type PluginsError,
	type PluginsOptions,
	type RolloutHost,
	type RolloutStep,
} from "../../../src/node/plugins/index.ts";
import { PluginWatcher } from "../../../src/node/plugins/watcher.ts";
import { constant } from "../../../src/state/index.ts";
import {
	changesOf,
	delivered,
	expectCollected,
	flushed,
	rejection,
	settledHeap,
	transported,
	valuesOf,
} from "../../support.ts";
import { waitFor } from "../../wait-for.ts";
import {
	gitRepository,
	HOST_PACKAGES,
	kindsOf,
	settleFileEvents,
	tempRoot,
	writeFiles,
	writePackage,
	writePlugin,
} from "./support.ts";

/**
 * The next read of a file held after its bytes arrived until `resume` resolves (`reached` says it got there): a save
 * or a discovery made during a build, between its read of a file and its end (`holdRead`); `counts` counts the reads
 * of each path, `opens` the opens (the watcher's content reads).
 */
const reads = vi.hoisted(() => ({
	path: "",
	reached: Promise.withResolvers<void>(),
	resume: Promise.withResolvers<void>(),
	counts: new Map<string, number>(),
	opens: new Map<string, number>(),
}));

/**
 * `deaf` makes `fs.watch` deliver nothing (every event lost: only an apply's sweep sees changes), `exhausted` makes it
 * throw for want of watches (ENOSPC: watching stops, sweeps still see everything); an lstat, stat or
 * open of a path in `gates` waits until the test releases it (`statGate`); `touched` lists the paths every stat, lstat,
 * realpath, readdir, open and readFile named, `calls` each such call as `"<call> <path>"`; a call in `unavailable`
 * (`"<call> <path>"`, `"readFile /x/package.json"`) finds no descriptor (EMFILE).
 */
const io = vi.hoisted(() => ({
	deaf: false,
	exhausted: false,
	gates: new Map<string, { readonly entered: () => void; readonly wait: Promise<void> }>(),
	touched: [] as string[],
	calls: [] as string[],
	unavailable: new Set<string>(),
}));

vi.mock("node:fs", async (importOriginal) => {
	const actual = await importOriginal<typeof Fs>();
	return {
		...actual,
		watch: (...args: Parameters<typeof Fs.watch>) => {
			if (io.exhausted) throw Object.assign(new Error("test: no watches left"), { code: "ENOSPC" });
			return io.deaf ? Object.assign(new EventEmitter(), { close() {} }) : actual.watch(...args);
		},
	};
});

vi.mock("node:fs/promises", async (importOriginal) => {
	const original = await importOriginal<typeof FsPromises>();
	const looked = async (path: string, call: string) => {
		io.touched.push(path);
		io.calls.push(`${call} ${path}`);
		if (io.unavailable.has(`${call} ${path}`)) throw Object.assign(new Error(`EMFILE: ${path}`), { code: "EMFILE" });
		const gate = io.gates.get(path);
		if (gate === undefined) return;
		gate.entered();
		await gate.wait;
	};
	return {
		...original,
		stat: async (path: string, ...rest: [Parameters<typeof original.stat>[1]?]) => {
			await looked(path, "stat");
			return original.stat(path, ...rest);
		},
		lstat: async (path: string, ...rest: [Parameters<typeof original.lstat>[1]?]) => {
			await looked(path, "lstat");
			return original.lstat(path, ...rest);
		},
		open: async (...args: Parameters<typeof FsPromises.open>) => {
			reads.opens.set(String(args[0]), (reads.opens.get(String(args[0])) ?? 0) + 1);
			await looked(String(args[0]), "open");
			return original.open(...args);
		},
		readdir: async (...args: Parameters<typeof FsPromises.readdir>) => {
			await looked(String(args[0]), "readdir");
			return original.readdir(...args);
		},
		realpath: async (...args: Parameters<typeof FsPromises.realpath>) => {
			await looked(String(args[0]), "realpath");
			return original.realpath(...args);
		},
		readFile: async (...args: Parameters<typeof FsPromises.readFile>) => {
			await looked(String(args[0]), "readFile");
			const bytes = await original.readFile(...args);
			reads.counts.set(String(args[0]), (reads.counts.get(String(args[0])) ?? 0) + 1);
			if (args[0] === reads.path) {
				reads.path = "";
				reads.reached.resolve();
				await reads.resume.promise;
			}
			return bytes;
		},
	};
});

/** Holds the stats of `path` (a sweep's look) until `release`; `entered` resolves once one is held. */
function statGate(path: string): { readonly entered: Promise<void>; release(): void } {
	const entered = Promise.withResolvers<void>();
	const released = Promise.withResolvers<void>();
	io.gates.set(path, { entered: entered.resolve, wait: released.promise });
	return {
		entered: entered.promise,
		release: () => {
			io.gates.delete(path);
			released.resolve();
		},
	};
}

/**
 * Puts the link `staged` where the link `path` is: renamed over it (on POSIX at once); Windows renames over no
 * directory link, so there the old one is removed first.
 */
function replaceLink(staged: string, path: string): void {
	if (process.platform === "win32") unlinkSync(path);
	renameSync(staged, path);
}

/** Runs `test` with `fs.watch` delivering nothing. */
async function deaf(test: () => Promise<void>): Promise<void> {
	io.deaf = true;
	try {
		await test();
	} finally {
		io.deaf = false;
	}
}

/** Holds the next read of `path` (a real path) until `reads.resume` resolves. */
function holdRead(path: string): void {
	reads.path = path;
	reads.reached = Promise.withResolvers();
	reads.resume = Promise.withResolvers();
}

/** How many facets were built in this file, by anyone; `fail` makes the next build reject (esbuild's service lost). */
const builds = vi.hoisted(() => ({ count: 0, fail: false }));

vi.mock("../../../src/node/plugins/build.ts", async (importOriginal) => {
	const original = await importOriginal<typeof Build>();
	return {
		...original,
		buildFacet: (...args: Parameters<typeof Build.buildFacet>) => {
			builds.count++;
			if (builds.fail) {
				builds.fail = false;
				return Promise.reject(new Error("the build service is gone"));
			}
			return original.buildFacet(...args);
		},
	};
});

/** An npm that installs nothing. */
const NO_NPM = { npmCommand: [process.execPath, "-e", "process.exit(0)", "--"] };

/**
 * An npm that installs nothing and is held until `release()` (`started()` waits until it runs; `rearm()` before another
 * install). The child polls for its release and gives up after 60 s (exit 1), so a failed test never leaves it
 * running; a test also aborts its install's context in `finally` (`held`).
 */
async function heldNpm() {
	const tools = await tempRoot();
	const [started, go] = [join(tools, "started"), join(tools, "go")];
	await writeFiles(tools, {
		"npm.mjs": [
			'import { existsSync, writeFileSync } from "node:fs";',
			`writeFileSync(${JSON.stringify(started)}, "");`,
			"const until = Date.now() + 60_000;",
			`const released = () => existsSync(${JSON.stringify(go)});`,
			"const wait = () => (released() ? process.exit(0) : Date.now() > until ? process.exit(1) : setTimeout(wait, 5));",
			"wait();",
		].join("\n"),
	});
	return {
		install: { npmCommand: [process.execPath, join(tools, "npm.mjs")] },
		started: () => waitFor(() => expect(readFileSync(started, "utf8")).toBe("")),
		release: () => writeFileSync(go, ""),
		rearm: () => {
			rmSync(go, { force: true });
			rmSync(started, { force: true });
		},
	};
}

/**
 * Runs `plugins.installDependencies(name)` with npm held (`npm`) while `during` runs, then releases it; the install's
 * context is aborted and its end awaited whatever happens, so no npm child outlives the test.
 */
async function held(
	plugins: Plugins,
	name: string,
	npm: Awaited<ReturnType<typeof heldNpm>>,
	during: () => Promise<void>,
): Promise<void> {
	npm.rearm();
	const controller = new AbortController();
	const installing = plugins.installDependencies(name, withAbortSignal(controller.signal, context));
	try {
		await npm.started();
		await during();
		npm.release();
		await installing;
	} finally {
		controller.abort(new Error("the test ended"));
		await installing.catch(() => {});
	}
}

/** The fixtures' contracts, as the `contracts` fixture declares them. */
const Worker = hostKind("test.worker");
const Notes = remote("test.notes", {
	version: 1,
	params: {},
	hostAddress: () => Worker(),
	state: { label: str(), count: int() },
	methods: { add: method(undefined, int()) },
});
const Index = local("test.index", { version: 1, params: {}, members: { label: str() } });
const Item = local("test.item", { version: 1, params: {}, members: { label: str() } });

/** A plugin `dir` serving `Item` labelled `label` from its worker facet. */
async function itemPlugin(root: string, dir: string, label: string): Promise<void> {
	await writePlugin(root, dir, { "worker.ts": itemSource(dir, label) });
}

/** The worker facet of `itemPlugin`'s plugin `dir`. */
function itemSource(dir: string, label: string): string {
	return [
		'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
		`const Item = local("test.${dir}", { version: 1, params: {}, members: { label: str() } });`,
		`export default defineFacet((host) => host.serve(Item, () => ({ label: constant(${JSON.stringify(label)}) })));`,
	].join("\n");
}

/** The report of an in-process step's one host. */
function reportOf(hosts: readonly RolloutHost[]): ReloadReport {
	const [entry] = hosts;
	if (entry === undefined || entry.kind !== "reloaded") throw new Error("no report");
	return entry.report;
}

/** The component over `root`, its reports collected. */
async function component(root: string): Promise<{ plugins: Plugins; reported: unknown[] }> {
	await settleFileEvents();
	const reported: unknown[] = [];
	const plugins = createPlugins(
		{
			roots: [root],
			kinds: kindsOf(HOST_PACKAGES),
			onError: (e) => reported.push(e),
		},
		context,
	);
	await settleFileEvents();
	return { plugins, reported };
}

/** The failures of a report as plugin names. */
const failedNames = (report: { readonly failed: readonly { readonly plugin: string }[] }) =>
	report.failed.map(({ plugin }) => plugin);

describe("per plugin at startup", () => {
	it("leaves out a plugin whose build fails, whose evaluation throws or whose setup throws; loads the others and core", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "good", "good");
		await writePlugin(root, "syntax", { "worker.ts": "export default {" });
		await writePlugin(root, "throws", {
			"worker.ts": 'throw new Error("at import");\nexport default {};',
		});
		await writePlugin(root, "setup", {
			"worker.ts":
				'import { defineFacet } from "@earendil-works/chord";\nexport default defineFacet(() => { throw new Error("in setup"); });',
		});
		const { plugins } = await component(root);
		const host = createHost({ onError: () => {} });
		const core = defineFacet((h) => h.serve(Item, () => ({ label: constant("core") })));
		const report = await plugins.load(
			host,
			{ kind: "worker", core: [{ name: "@app/core", facet: core }], modules: HOST_PACKAGES },
			context,
		);
		expect(report.failed.map(({ plugin, error }) => [plugin, (error as Error).message])).toEqual([
			["syntax", expect.stringMatching(/^plugin "syntax": its worker facet failed to build:\nworker\.ts:1:/)],
			["throws", "at import"],
			["setup", 'plugin "setup": in setup'],
		]);
		const Good = local("test.good", { version: 1, params: {}, members: { label: str() } });
		expect((await host.get(Good, {}, context)).label.value).toBe("good");
		expect((await host.get(Item, {}, context)).label.value).toBe("core");
		await host.close(context);
		plugins.close();
	});
});

describe("per plugin at reload", () => {
	/** A host loaded with plugins `a`, `b` and `c` (worker facets), and the component. */
	async function loaded() {
		const root = await tempRoot();
		for (const dir of ["a", "b", "c"]) await itemPlugin(root, dir, `${dir}1`);
		const { plugins } = await component(root);
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
		const label = async (dir: string) =>
			(await host.get(local(`test.${dir}`, { version: 1, params: {}, members: { label: str() } }), {}, context))
				.label.value;
		return { root, plugins, host, label };
	}

	it("rebuilds one plugin of three: only it changes; the others are passed as the same facets, untouched", async () => {
		const { root, plugins, host, label } = await loaded();
		await itemPlugin(root, "b", "b2");
		const built = await plugins.build(["b"], context);
		expect(built.facets.map(({ plugin, facet }) => [plugin, facet])).toEqual([["b", "worker"]]);
		const report = await plugins.reload(host, built, context);
		expect(report.plugins).toEqual({ added: [], changed: ["b"], removed: [] });
		expect(report.objects).toEqual([{ object: "test.b", kind: "restarted" }]);
		expect([await label("a"), await label("b"), await label("c")]).toEqual(["a1", "b2", "c1"]);
		// Built again unchanged: the same digest, nothing reloaded.
		const again = await plugins.reload(host, await plugins.build(["b"], context), context);
		expect(again.plugins).toEqual({ added: [], changed: [], removed: [] });
		await host.close(context);
		plugins.close();
	});

	it("keeps the loaded facet of a plugin whose build fails or whose evaluation throws; the others apply", async () => {
		const { root, plugins, host, label } = await loaded();
		await writeFiles(join(root, "a"), { "worker.ts": "export default {" });
		await writeFiles(join(root, "b"), { "worker.ts": 'throw new Error("at import");\nexport default {};' });
		await itemPlugin(root, "c", "c2");
		const report = await plugins.reload(host, await plugins.build(["a", "b", "c"], context), context);
		expect(report.plugins).toEqual({ added: [], changed: ["c"], removed: [] });
		expect(failedNames(report)).toEqual(["a", "b"]);
		expect([await label("a"), await label("b"), await label("c")]).toEqual(["a1", "b1", "c2"]);
		await host.close(context);
		plugins.close();
	});

	it("adds a plugin discovered since, removes one no longer there; an added plugin that fails is left out", async () => {
		const { root, plugins, host, label } = await loaded();
		await itemPlugin(root, "d", "d1");
		await writePlugin(root, "e", { "worker.ts": "export default {" });
		await rm(join(root, "c"), { recursive: true });
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value).toMatchObject({ set: true }));
		const built = await plugins.build([], context);
		expect(built.removed).toEqual(["c"]);
		const report = await plugins.reload(host, built, context);
		expect(report.plugins).toEqual({ added: ["d"], changed: [], removed: ["c"] });
		expect(failedNames(report)).toEqual(["e"]);
		expect(await label("d")).toBe("d1");
		await host.close(context);
		plugins.close();
	});

	it("discovers again for a named plugin the watcher has not reported yet: removed, or new", async () => {
		const { root, plugins, host } = await loaded();
		// Built in the same tick as the change, before any file event can arrive: the watcher has marked nothing yet.
		rmSync(join(root, "c"), { recursive: true });
		const removed = await plugins.build(["c"], context);
		expect(removed.removed).toEqual(["c"]);
		expect(Object.keys(removed.plugins)).toEqual([]);
		expect((await plugins.reload(host, removed, context)).plugins.removed).toEqual(["c"]);
		await settleFileEvents();
		mkdirSync(join(root, "f"));
		writeFileSync(join(root, "f", "package.json"), JSON.stringify({ name: "f", type: "module" }));
		writeFileSync(join(root, "f", "worker.ts"), itemSource("f", "f1"));
		const added = await plugins.build(["f"], context);
		expect(Object.keys(added.plugins)).toEqual(["f"]);
		expect((await plugins.reload(host, added, context)).plugins.added).toEqual(["f"]);
		await host.close(context);
		plugins.close();
	});

	it("keeps a consumer edited together with a provider whose new build fails (the closure rule through builds)", async () => {
		const root = await tempRoot();
		const provider = (version: number) =>
			[
				'import { constant, defineFacet, local, int } from "@earendil-works/chord";',
				`export const P = local("test.provider", { version: ${version}, params: {}, members: { n: int() } });`,
				`export default defineFacet((host) => host.serve(P, () => ({ n: constant(${version}) })));`,
			].join("\n");
		const consumer = (version: number) =>
			[
				'import { defineFacet, local, int, str } from "@earendil-works/chord";',
				`const P = local("test.provider", { version: ${version}, params: {}, members: { n: int() } });`,
				'const C = local("test.consumer", { version: 1, params: {}, members: { label: str() } });',
				`export default defineFacet((host) => host.serve(C, (_, self) => ({ label: self.derive([self.get(P, {}).n], ([n]) => "v${version} " + n) })));`,
			].join("\n");
		await writePlugin(root, "provider", { "worker.ts": provider(1) });
		await writePlugin(root, "consumer", { "worker.ts": consumer(1) });
		const { plugins } = await component(root);
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
		const C = local("test.consumer", { version: 1, params: {}, members: { label: str() } });
		const shown = await host.get(C, {}, context);
		await writeFiles(join(root, "provider"), { "worker.ts": `${provider(2)}\nexport const broken = ;` });
		await writeFiles(join(root, "consumer"), { "worker.ts": consumer(2) });
		const report = await plugins.reload(host, await plugins.build(["provider", "consumer"], context), context);
		expect(failedNames(report)).toEqual(["provider", "consumer"]);
		expect((report.failed[1]!.error as Error).message).toBe(
			'plugin "consumer": needs test.provider v2, which plugin "provider" serves on its old code',
		);
		expect(shown.label.value).toBe("v1 1");
		await host.close(context);
		plugins.close();
	});
});

describe("rollout", () => {
	/** A step recording its name into `order`, answering `report` for one host (or `hosts`), or rejecting with `error`. */
	const step = (
		name: string,
		order: string[],
		outcome: { report?: ReloadReport; hosts?: readonly RolloutHost[]; error?: Error },
		kinds: readonly string[] = ["worker"],
	): RolloutStep => ({
		name,
		kinds,
		reload: async () => {
			order.push(name);
			if (outcome.error !== undefined) throw outcome.error;
			return { hosts: outcome.hosts ?? [{ kind: "reloaded", host: name, report: outcome.report! }] };
		},
	});
	const report = (failed: readonly string[]): ReloadReport => ({
		plugins: { added: [], changed: [], removed: [] },
		failed: failed.map((plugin) => ({ plugin, error: new Error("x") })),
		objects: [],
	});

	it("runs the steps in order, clears the marks of plugins applied on every step, keeps a plugin failed on any", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		await itemPlugin(root, "b", "b1");
		const { plugins } = await component(root);
		await plugins.scripts("worker", context);
		await writeFile(join(root, "a", "worker.ts"), "// a\n");
		await writeFile(join(root, "b", "worker.ts"), "// b\n");
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value).toMatchObject({ dirty: ["a", "b"] }));
		const built = await plugins.build(["a", "b"], context);
		const order: string[] = [];
		const result = await plugins.rollout(
			[step("server", order, { report: report([]) }), step("worker", order, { report: report(["b"]) })],
			built,
			context,
		);
		expect([order, result.stopped, result.steps.map(({ name }) => name)]).toEqual([
			["server", "worker"],
			undefined,
			["server", "worker"],
		]);
		expect(plugins.state.value).toMatchObject({ dirty: ["b"] });
		plugins.close();
	});

	it("counts a host's error as the step's built plugins failing there; a host stopped cleanly dirties nothing (D12)", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		await itemPlugin(root, "b", "b1");
		const { plugins } = await component(root);
		await plugins.scripts("worker", context);
		await writeFile(join(root, "a", "worker.ts"), "// a\n");
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value).toMatchObject({ dirty: ["a"] }));
		const stopped: RolloutHost[] = [{ kind: "stopped", host: "session|S1" }];
		await plugins.rollout([step("workers", [], { hosts: stopped })], await plugins.build(["a"], context), context);
		expect(plugins.state.value).toMatchObject({ dirty: [] });
		await writeFile(join(root, "a", "worker.ts"), "// a again\n");
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value).toMatchObject({ dirty: ["a"] }));
		const crashed: RolloutHost[] = [
			{ kind: "reloaded", host: "session|S1", report: report([]) },
			{ kind: "failed", host: "session|S2", error: new Error("crashed") },
		];
		const result = await plugins.rollout(
			[step("workers", [], { hosts: crashed })],
			await plugins.build(["a"], context),
			context,
		);
		expect(result.steps).toEqual([{ name: "workers", hosts: crashed }]);
		expect(plugins.state.value).toMatchObject({ dirty: ["a"] });
		plugins.close();
	});

	it("keeps dirty a plugin whose built kind no step shipped", async () => {
		const root = await tempRoot();
		await writePlugin(root, "a", { "worker.ts": "export default { setup: () => {} };", "server.ts": "" });
		const { plugins } = await component(root);
		await plugins.scripts("worker", context);
		await plugins.scripts("server", context);
		await writeFile(join(root, "a", "worker.ts"), "export default { setup: () => {} }; // edited\n");
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value).toMatchObject({ dirty: ["a"] }));
		const built = await plugins.build(["a"], context);
		await plugins.rollout([step("worker", [], { report: report([]) })], built, context);
		expect(plugins.state.value).toMatchObject({ dirty: ["a"] });
		await plugins.rollout(
			[step("worker", [], { report: report([]) }), step("server", [], { report: report([]) }, ["server"])],
			built,
			context,
		);
		expect(plugins.state.value).toMatchObject({ dirty: [] });
		plugins.close();
	});

	it("stops at a step that rejects, clearing no mark; a change during the build keeps its mark", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const { plugins } = await component(root);
		await plugins.scripts("worker", context);
		await writeFile(join(root, "a", "worker.ts"), "// 1\n");
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value).toMatchObject({ dirty: ["a"] }));
		const built = await plugins.build(["a"], context);
		const order: string[] = [];
		const stopped = await plugins.rollout(
			[step("server", order, { error: new Error("closed") }), step("worker", order, { report: report([]) })],
			built,
			context,
		);
		expect([order, stopped.stopped?.step, (stopped.stopped?.error as Error).message]).toEqual([
			["server"],
			"server",
			"closed",
		]);
		expect(plugins.state.value).toMatchObject({ dirty: ["a"] });
		// Saved again after the build: applied, the mark stays (the build did not include the new content).
		const later = await plugins.build(["a"], context);
		await writeFile(join(root, "a", "worker.ts"), "// 2\n");
		await settleFileEvents();
		await waitFor(async () => {
			await plugins.rollout([step("server", [], { report: report([]) })], later, context);
			expect(plugins.state.value).toMatchObject({ dirty: ["a"] });
		});
		plugins.close();
	});
});

describe("apply (round 2 of the perf pass, ERNDL-1060)", () => {
	/** A step that waits for `held` once it began (`began` resolves), then reloads no host. */
	const heldStep = (began: () => void, held: Promise<void>): RolloutStep => ({
		name: "held",
		kinds: ["worker"],
		reload: async () => {
			began();
			await held;
			return { hosts: [] };
		},
	});

	it("builds and rolls out one apply at a time: a call starts its verify and build once the previous apply ended", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const { plugins } = await component(root);
		const began = Promise.withResolvers<void>();
		const held = Promise.withResolvers<void>();
		const first = plugins.apply([heldStep(began.resolve, held.promise)], context);
		await began.promise;
		// Its turn starts with its verify, then its build.
		// This file runs in its own module graph without `restoreMocks`: the spy on the prototype is undone here.
		const verify = vi.spyOn(PluginWatcher.prototype, "verify");
		try {
			const second = plugins.apply([], context);
			await new Promise((resolve) => setImmediate(resolve));
			expect(verify).not.toHaveBeenCalled();
			held.resolve();
			expect((await first).stopped).toBeUndefined();
			expect((await second).stopped).toBeUndefined();
			expect(verify).toHaveBeenCalledTimes(1);
		} finally {
			verify.mockRestore();
			plugins.close();
		}
	});

	it("lets a queued caller stop waiting (Astra): its apply builds nothing, the next one waits for the first", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const { plugins } = await component(root);
		const began = Promise.withResolvers<void>();
		const held = Promise.withResolvers<void>();
		const first = plugins.apply([heldStep(began.resolve, held.promise)], context);
		await began.promise;
		// Its turn starts with its verify, then its build.
		const verify = vi.spyOn(PluginWatcher.prototype, "verify");
		try {
			const controller = new AbortController();
			const second = plugins.apply([], withAbortSignal(controller.signal, context));
			controller.abort(new Error("the caller left"));
			expect(await rejection(second)).toMatchObject({ message: "the caller left" });
			const third = plugins.apply([], context);
			await new Promise((resolve) => setImmediate(resolve));
			expect(verify).not.toHaveBeenCalled();
			held.resolve();
			await first;
			expect((await third).stopped).toBeUndefined();
			expect(verify).toHaveBeenCalledTimes(1);
		} finally {
			verify.mockRestore();
			plugins.close();
		}
	});
});

describe("an apply's sweep and its base answer (D136, D172; ERNDL-1294 rounds 2 to 4)", () => {
	/** A step of `worker` facets with no running hosts. */
	const noHosts: RolloutStep = { name: "workers", kinds: ["worker"], reload: async () => ({ hosts: [] }) };

	/** Whether plugin `name`'s current worker script shows `label`. */
	const shows = (plugins: Plugins, name: string, label: string) => {
		const built = plugins.current("worker")!.find(({ plugin }) => plugin.name === name)!.built;
		return built.kind === "script" && built.source.includes(JSON.stringify(label));
	};

	it("builds a plugin file saved just before the apply, with no event-loop turn between (Astra, round 2, must 1)", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const { plugins } = await component(root);
		await plugins.scripts("worker", context);
		await plugins.apply([noHosts], context);
		writeFileSync(join(root, "a", "worker.ts"), itemSource("a", "a2"));
		const rolled = await plugins.apply([noHosts], context);
		expect(rolled.stopped).toBeUndefined();
		expect(shows(plugins, "a", "a2")).toBe(true);
		plugins.close();
	});

	it("rebuilds a plugin whose .txt file (esbuild's default loader) changed with no event: the sweep reads it", async () => {
		await deaf(async () => {
			const root = await tempRoot();
			await writePlugin(root, "a", {
				"web.ts": 'import message from "./message.txt";\nexport const shown = message;',
				"message.txt": "first_message",
			});
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const code = async () => {
				const built = (await plugins.scripts("web", context))[0]!.built;
				return built.kind === "script" ? built.source : built.errors.join("; ");
			};
			expect(await code()).toContain("first_message");
			await writeFile(join(root, "a", "message.txt"), "other_message");
			await plugins.apply([NO_PAGES], context);
			expect(await code()).toContain("other_message");
			plugins.close();
		});
	});

	it("answers a base file saved just before the apply, with no event-loop turn between", async () => {
		const root = await tempRoot();
		const base = await realpath(await tempRoot());
		const file = join(base, "api.ts");
		await writeFile(file, "export const v = 1;");
		await settleFileEvents();
		const plugins = createPlugins(
			{ roots: [root], base: [base], kinds: kindsOf(HOST_PACKAGES), onError: () => {} },
			context,
		);
		await settleFileEvents();
		expect((await plugins.apply([noHosts], context)).restartNeeded).toEqual([]);
		writeFileSync(file, "export const v = 2;");
		expect((await plugins.apply([noHosts], context)).restartNeeded).toEqual([file]);
		plugins.close();
	});

	it("answers once its rollout ran, also when its caller aborted during the last step (round 2, should 1)", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const { plugins } = await component(root);
		const controller = new AbortController();
		const leaving: RolloutStep = {
			name: "workers",
			kinds: ["worker"],
			reload: async () => {
				controller.abort(new Error("the caller left"));
				return { hosts: [] };
			},
		};
		const rolled = await plugins.apply([leaving], withAbortSignal(controller.signal, context));
		expect(rolled).toMatchObject({ stopped: undefined, restartNeeded: [] });
		plugins.close();
	});

	/** A step of `web` facets with no running hosts. */
	const noPages: RolloutStep = { name: "web", kinds: ["web"], reload: async () => ({ hosts: [] }) };

	/** The current web script of the one plugin. */
	const webOf = async (plugins: Plugins) => {
		const built = (await plugins.scripts("web", context))[0]!.built;
		return built.kind === "script" ? built.source : built.errors.join("; ");
	};

	it("ships no edit of a plugin an installed root links to (D26, D210; Astra, round 3, must 3)", async () => {
		await deaf(async () => {
			const dir = await tempRoot();
			const root = join(dir, "shipped", "plugins");
			mkdirSync(root, { recursive: true });
			const outside = await writePlugin(dir, "dev", { "web.ts": 'export default "old_123";' });
			symlinkSync(outside, join(root, "p"), "dir");
			const plugins = createPlugins(
				{
					roots: [{ path: root, installed: true }],
					kinds: { web: { platform: "browser", hostPackages: [] } },
					onError: () => {},
				},
				context,
			);
			try {
				expect(await webOf(plugins)).toContain("old_123");
				writeFileSync(join(outside, "web.ts"), 'export default "new_456";');
				await plugins.apply([noPages], context);
				expect(await webOf(plugins)).toContain("old_123");
			} finally {
				plugins.close();
			}
		});
	});

	it("rebuilds a facet whose shared input another facet already read anew (Astra, round 3, must 2)", async () => {
		await deaf(async () => {
			const root = await tempRoot();
			const dir = await writePlugin(root, "a", {
				"web.ts": 'export { v as default } from "./common.ts";',
				"worker.ts": 'export { v as default } from "./common.ts";',
				"common.ts": 'export const v = "old_123";',
			});
			const plugins = createPlugins(
				{
					roots: [root],
					kinds: {
						web: { platform: "browser", hostPackages: [] },
						worker: { platform: "node", hostPackages: [] },
					},
					onError: () => {},
				},
				context,
			);
			try {
				expect(await webOf(plugins)).toContain("old_123");
				writeFileSync(join(dir, "common.ts"), 'export const v = "new_456";');
				const worker = (await plugins.scripts("worker", context))[0]!.built;
				expect(worker.kind === "script" && worker.source).toContain("new_456");
				await plugins.apply([{ ...noPages, kinds: ["web", "worker"] }], context);
				expect(await webOf(plugins)).toContain("new_456");
			} finally {
				plugins.close();
			}
		});
	});

	it("rediscovers a root's plugin link renamed over by another of the same name (Astra, round 3, must 4)", async () => {
		await deaf(async () => {
			const root = await tempRoot();
			const outside = await tempRoot();
			const one = await writePlugin(outside, "one", { "web.ts": 'export default "old_123";' });
			const two = await writePlugin(outside, "two", { "web.ts": 'export default "new_456";' });
			symlinkSync(one, join(root, "plugin"), "dir");
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			try {
				expect(await webOf(plugins)).toContain("old_123");
				symlinkSync(two, join(outside, "link"), "dir");
				replaceLink(join(outside, "link"), join(root, "plugin"));
				await plugins.apply([noPages], context);
				expect(await webOf(plugins)).toContain("new_456");
			} finally {
				plugins.close();
			}
		});
	});

	it("runs no rollout step once closed while its build ran (Astra, round 3, must 5)", async () => {
		const root = await realpath(await tempRoot());
		const dir = await writePlugin(root, "a", { "web.ts": "export default 1;" });
		const plugins = createPlugins(
			{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
			context,
		);
		await plugins.scripts("web", context);
		await writeFile(join(dir, "web.ts"), "export default 2;");
		let ran = 0;
		const counting: RolloutStep = {
			...noPages,
			reload: async () => {
				ran++;
				return { hosts: [] };
			},
		};
		holdRead(join(dir, "web.ts"));
		try {
			const applied = plugins.apply([counting], context).then(
				() => "settled",
				() => "settled",
			);
			await reads.reached.promise;
			plugins.close();
			reads.resume.resolve();
			expect(await applied).toBe("settled");
			expect(ran).toBe(0);
		} finally {
			reads.resume.resolve();
			plugins.close();
		}
	});

	it("runs no rollout step once closed while its sweep looked (Astra, round 3, must 5)", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "web.ts": "export default 1;" });
		const plugins = createPlugins(
			{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
			context,
		);
		await plugins.scripts("web", context);
		const gate = statGate(root);
		let ran = 0;
		const counting: RolloutStep = {
			...noPages,
			reload: async () => {
				ran++;
				return { hosts: [] };
			},
		};
		try {
			const applied = plugins.apply([counting], context).then(
				() => "settled",
				() => "settled",
			);
			await gate.entered;
			plugins.close();
			expect(await Promise.race([applied, new Promise((resolve) => setTimeout(() => resolve("held"), 150))])).toBe(
				"settled",
			);
			gate.release();
			await new Promise((resolve) => setTimeout(resolve, 50));
			expect(ran).toBe(0);
		} finally {
			gate.release();
			plugins.close();
		}
	});

	it("rebuilds at the next apply a file saved during a slow first build, after the build read it (Opus, Astra 3, round 4)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "p", {
				"web.ts": 'export { v as default } from "./data.ts";',
				"data.ts": 'export const v = "old_123";',
			});
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			holdRead(join(dir, "data.ts"));
			try {
				const first = webOf(plugins);
				await reads.reached.promise;
				writeFileSync(join(dir, "data.ts"), 'export const v = "new_456";');
				reads.resume.resolve();
				expect(await first).toContain("old_123");
				await plugins.apply([noPages], context);
				expect(await webOf(plugins)).toContain("new_456");
			} finally {
				reads.resume.resolve();
				plugins.close();
			}
		});
	});

	it("ships a plugin whose folder was renamed after another plugin came (Astra 2, round 4)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "p", { "web.ts": "export default 1;" });
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const names = async () => (await plugins.scripts("web", context)).map(({ plugin }) => plugin.name).sort();
			try {
				expect(await names()).toEqual(["p"]);
				await writePlugin(root, "q", { "web.ts": "export default 2;" });
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["p", "q"]);
				renameSync(dir, join(root, "renamed"));
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["q", "renamed"]);
			} finally {
				plugins.close();
			}
		});
	});

	it("takes a package.json saved while discovery read it for a change: the hash is of the bytes parsed (Astra 2, round 4)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "p", { "web.ts": "export default 1;" });
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			holdRead(join(dir, "package.json"));
			try {
				const first = plugins.scripts("web", context);
				await reads.reached.promise;
				writeFileSync(
					join(dir, "package.json"),
					JSON.stringify({ type: "module", dependencies: { marked: "1.0.0" } }),
				);
				reads.resume.resolve();
				expect((await first)[0]!.plugin.package?.dependencies).toEqual([]);
				await plugins.apply([noPages], context);
				// The plugin builds as before (its package's folder is the same): only its record and install mark change.
				expect(plugins.discovery.plugins[0]!.package?.dependencies).toEqual(["marked"]);
				expect(plugins.state.value.install).toEqual(["p"]);
			} finally {
				reads.resume.resolve();
				plugins.close();
			}
		});
	});

	it("starts no build once closed while its discovery ran (round 4)", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "web.ts": "export default 1;" });
		await settleFileEvents();
		const plugins = createPlugins(
			{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
			context,
		);
		await plugins.scripts("web", context);
		await settleFileEvents();
		const added = await writePlugin(root, "b", { "web.ts": "export default 2;" });
		await waitFor(() => expect(plugins.state.value).toMatchObject({ set: true }));
		holdRead(join(added, "package.json"));
		try {
			const applied = plugins.apply([noPages], context).then(
				() => "settled",
				() => "settled",
			);
			await reads.reached.promise;
			plugins.close();
			reads.resume.resolve();
			expect(await applied).toBe("settled");
			expect(reads.counts.get(join(added, "web.ts")) ?? 0).toBe(0);
		} finally {
			reads.resume.resolve();
			plugins.close();
		}
	});

	it("registers nothing from a build that ends after the close (Astra 6, round 4)", async () => {
		const root = await realpath(await tempRoot());
		const dir = await writePlugin(root, "p", {
			"web.ts": 'export { v as default } from "./data.ts";',
			"data.ts": "export const v = 1;",
		});
		const plugins = createPlugins(
			{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
			context,
		);
		// The component's marks are its watcher's.
		const watcher = plugins.state as unknown as PluginWatcher;
		holdRead(join(dir, "data.ts"));
		try {
			const applied = plugins.apply([noPages], context).then(
				() => "settled",
				() => "settled",
			);
			await reads.reached.promise;
			plugins.close();
			expect(watcher.tracked).toBe(0);
			reads.resume.resolve();
			expect(await applied).toBe("settled");
			expect(watcher.tracked).toBe(0);
		} finally {
			reads.resume.resolve();
			plugins.close();
		}
	});

	it("ships the plugin a package's chord.plugins selects after it changed to another existing folder (Astra 3, round 5)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const pack = join(root, "pack");
			await writePlugin(pack, "one", { "web.ts": "export default 1;" });
			await writePlugin(pack, "two", { "web.ts": "export default 2;" });
			const listing = (folder: string) => JSON.stringify({ chord: { plugins: [folder] } });
			writeFileSync(join(pack, "package.json"), listing("one"));
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const names = async () => (await plugins.scripts("web", context)).map(({ plugin }) => plugin.name);
			try {
				expect(await names()).toEqual(["pack/one"]);
				writeFileSync(join(pack, "package.json"), listing("two"));
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["pack/two"]);
			} finally {
				plugins.close();
			}
		});
	});

	it("discovers a plugin whose invalid package.json was repaired in place (Astra 3, round 5)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "p", { "web.ts": "export default 1;" });
			writeFileSync(join(dir, "package.json"), "{");
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			try {
				expect(await plugins.scripts("web", context)).toEqual([]);
				writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "p", type: "module" }));
				await plugins.apply([noPages], context);
				expect((await plugins.scripts("web", context)).map(({ plugin }) => plugin.name)).toEqual(["p"]);
			} finally {
				plugins.close();
			}
		});
	});

	it("ships the plugin a package linked into a root selects after its chord.plugins changed (Astra 4, round 6)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const pack = join(await realpath(await tempRoot()), "package");
			await writePlugin(pack, "one", { "web.ts": "export default 1;" });
			await writePlugin(pack, "two", { "web.ts": "export default 2;" });
			const listing = (folder: string) => JSON.stringify({ chord: { plugins: [folder] } });
			writeFileSync(join(pack, "package.json"), listing("one"));
			symlinkSync(pack, join(root, "p"), "dir");
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const names = async () => (await plugins.scripts("web", context)).map(({ plugin }) => plugin.name);
			try {
				expect(await names()).toEqual(["p/one"]);
				writeFileSync(join(pack, "package.json"), listing("two"));
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["p/two"]);
			} finally {
				plugins.close();
			}
		});
	});

	it("discovers a plugin linked into a root whose invalid package.json was repaired (Astra 4, round 6)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(await realpath(await tempRoot()), "p", {
				"web.ts": "export default 1;",
			});
			symlinkSync(dir, join(root, "p"), "dir");
			writeFileSync(join(dir, "package.json"), "{");
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			try {
				expect(await plugins.scripts("web", context)).toEqual([]);
				writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "p", type: "module" }));
				await plugins.apply([noPages], context);
				expect((await plugins.scripts("web", context)).map(({ plugin }) => plugin.name)).toEqual(["p"]);
			} finally {
				plugins.close();
			}
		});
	});

	it("ships a linked plugin again once its missing facet file is back (Astra 3, round 7)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(await realpath(await tempRoot()), "p", {
				"web.ts": "export default 1;",
			});
			const manifest = join(dir, "web.ts");
			symlinkSync(dir, join(root, "p"), "dir");
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const names = async () => (await plugins.scripts("web", context)).map(({ plugin }) => plugin.name);
			try {
				expect(await names()).toEqual(["p"]);
				rmSync(manifest);
				await plugins.apply([noPages], context);
				expect(await names()).toEqual([]);
				writeFileSync(manifest, "export default 2;");
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["p"]);
			} finally {
				plugins.close();
			}
		});
	});

	it("ships a linked plugin whose directory went and came back with its package.json (D185)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const outside = await realpath(await tempRoot());
			const dir = await writePlugin(outside, "p", { "web.ts": "export default 1;" });
			symlinkSync(dir, join(root, "p"), "dir");
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const names = async () => (await plugins.scripts("web", context)).map(({ plugin }) => plugin.name);
			try {
				expect(await names()).toEqual(["p"]);
				rmSync(dir, { recursive: true });
				await plugins.apply([noPages], context);
				expect(await names()).toEqual([]);
				// The link leads nowhere meanwhile; its directory comes back whole.
				await plugins.apply([noPages], context);
				await writePlugin(outside, "p", { "web.ts": "export default 2;" });
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["p"]);
			} finally {
				plugins.close();
			}
		});
	});

	it("keeps a plugin two roots link to as the earlier root's, an installed later root's duplicate aside (Astra 4, round 7)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const root = join(dir, "myplugins");
			const installed = join(dir, "shipped", "plugins");
			const plugin = await writePlugin(dir, "p", { "web.ts": "export default 1;" });
			for (const each of [root, installed]) {
				mkdirSync(each, { recursive: true });
				symlinkSync(plugin, join(each, "p"), "dir");
			}
			const plugins = createPlugins(
				{
					roots: [root, { path: installed, installed: true }],
					kinds: { web: { platform: "browser", hostPackages: [] } },
					onError: () => {},
				},
				context,
			);
			const shipped = async () =>
				(await plugins.scripts("web", context)).map(({ plugin }) => [plugin.name, plugin.root]);
			try {
				expect(await shipped()).toEqual([["p", root]]);
				writeFileSync(join(plugin, "web.ts"), "export default 2;");
				await plugins.apply([noPages], context);
				expect(await shipped()).toEqual([["p", root]]);
				expect((await plugins.scripts("web", context))[0]!.built).toMatchObject({ kind: "script" });
			} finally {
				plugins.close();
			}
		});
	});

	it("ships the plugin a root's link names after the link was unlinked and made again to another package (Astra 2, round 8)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const outside = await realpath(await tempRoot());
			symlinkSync(join(outside, "one"), join(root, "p"), "dir");
			const valid = await writePlugin(outside, "valid", { "web.ts": "export default 1;" });
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const names = async () => (await plugins.scripts("web", context)).map(({ plugin }) => plugin.name);
			try {
				expect(await names()).toEqual([]);
				unlinkSync(join(root, "p"));
				symlinkSync(valid, join(root, "p"), "dir");
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["p"]);
			} finally {
				plugins.close();
			}
		});
	});

	it("ships again a plugin a linked package lists in chord.plugins once its folder is back (Astra 3, round 8)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const pack = join(await realpath(await tempRoot()), "package");
			await writePlugin(pack, "sub", { "web.ts": "export default 1;" });
			writeFileSync(join(pack, "package.json"), JSON.stringify({ chord: { plugins: ["sub"] } }));
			symlinkSync(pack, join(root, "pack"), "dir");
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const names = async () => (await plugins.scripts("web", context)).map(({ plugin }) => plugin.name);
			try {
				expect(await names()).toEqual(["pack/sub"]);
				rmSync(join(pack, "sub"), { recursive: true });
				await plugins.apply([noPages], context);
				expect(await names()).toEqual([]);
				await writePlugin(pack, "sub", { "web.ts": "export default 2;" });
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["pack/sub"]);
			} finally {
				plugins.close();
			}
		});
	});

	it("ships again the plugin of a linked repository (its facet files in src/) once the repository is back (Astra 3, round 8)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const checkout = join(await realpath(await tempRoot()), "checkout");
			await writeFiles(join(checkout, "src"), { "web.ts": "export default 1;" });
			symlinkSync(checkout, join(root, "checkout"), "dir");
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const names = async () => (await plugins.scripts("web", context)).map(({ plugin }) => plugin.name);
			try {
				expect(await names()).toEqual(["checkout"]);
				rmSync(checkout, { recursive: true });
				await plugins.apply([noPages], context);
				expect(await names()).toEqual([]);
				await writeFiles(join(checkout, "src"), { "web.ts": "export default 2;" });
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["checkout"]);
			} finally {
				plugins.close();
			}
		});
	});

	it("ships a plugin a linked package's chord.plugins glob gains, nothing else changed (D191)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const pack = join(await realpath(await tempRoot()), "package");
			await writePlugin(join(pack, "plugins"), "one", { "web.ts": "export default 1;" });
			writeFileSync(join(pack, "package.json"), JSON.stringify({ chord: { plugins: ["plugins/*"] } }));
			symlinkSync(pack, join(root, "pack"), "dir");
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const names = async () => (await plugins.scripts("web", context)).map(({ plugin }) => plugin.name);
			try {
				expect(await names()).toEqual(["pack/plugins/one"]);
				await writePlugin(join(pack, "plugins"), "two", { "web.ts": "export default 2;" });
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["pack/plugins/one", "pack/plugins/two"]);
			} finally {
				plugins.close();
			}
		});
	});

	it("asks for an install for a package.json edited with no event (D191)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "p", { "web.ts": "export default 1;" });
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			try {
				await plugins.scripts("web", context);
				writeFileSync(
					join(dir, "package.json"),
					JSON.stringify({ name: "p", type: "module", dependencies: { marked: "1.0.0" } }),
				);
				await plugins.apply([noPages], context);
				expect(plugins.state.value).toMatchObject({ install: ["p"] });
			} finally {
				plugins.close();
			}
		});
	});

	it("reads nothing of an installed root at an apply: it is listed once (D191, D26, D210)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const installed = join(dir, "shipped", "plugins");
			const root = join(dir, "plugins");
			await writePlugin(installed, "builtin", { "web.ts": "export default 1;" });
			await writePlugin(root, "p", { "web.ts": "export default 2;" });
			const plugins = createPlugins(
				{
					roots: [{ path: installed, installed: true }, root],
					kinds: { web: { platform: "browser", hostPackages: [] } },
					onError: () => {},
				},
				context,
			);
			try {
				expect((await plugins.scripts("web", context)).map(({ plugin }) => plugin.name)).toEqual(["builtin", "p"]);
				io.touched.length = 0;
				await plugins.apply([noPages], context);
				expect(io.touched.filter((path) => path.startsWith(installed))).toEqual([]);
				expect(io.touched.some((path) => path.startsWith(root))).toBe(true);
			} finally {
				plugins.close();
			}
		});
	});

	it("reads nothing under node_modules at an apply: a root's plugin linked into node_modules (Astra 4, round 5)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const root = join(dir, "plugins");
			const target = await writePlugin(join(dir, "node_modules"), "p", { "web.ts": "export default 1;" });
			mkdirSync(root);
			symlinkSync(target, join(root, "p"), "dir");
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			try {
				expect((await plugins.scripts("web", context))[0]!.built.kind).toBe("script");
				reads.opens.clear();
				await plugins.apply([noPages], context);
				expect([...reads.opens.keys()].filter((path) => path.startsWith(join(dir, "node_modules")))).toEqual([]);
			} finally {
				plugins.close();
			}
		});
	});

	it("reads a plugin file that is also a new base source once per apply (Astra 6, round 5)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const plugins = createPlugins(
				{
					roots: [root],
					base: [root],
					kinds: { web: { platform: "browser", hostPackages: [] } },
					onError: () => {},
				},
				context,
			);
			try {
				const dir = await writePlugin(root, "p", { "web.ts": "export default 1;" });
				const file = join(dir, "web.ts");
				// Older than the racy window: a scan between the clear and the apply's verify (a new watch's) reads it not.
				const old = new Date(Date.now() - 3_600_000);
				utimesSync(file, old, old);
				await plugins.scripts("web", context);
				reads.opens.clear();
				expect((await plugins.apply([noPages], context)).restartNeeded).toContain(file);
				expect(reads.opens.get(file)).toBe(1);
			} finally {
				plugins.close();
			}
		});
	});

	it("holds nothing from a discovery that ends after the close: a linked plugin's tree is not watched (Astra 5, round 5)", async () => {
		const root = await realpath(await tempRoot());
		// Linked from outside the root: a discovery that knows it watches its directory as a tree of its own.
		const dir = await writePlugin(await realpath(await tempRoot()), "p", {
			"web.ts": "export default 1;",
		});
		symlinkSync(dir, join(root, "p"), "dir");
		const plugins = createPlugins(
			{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
			context,
		);
		// The component's marks are its watcher's.
		const watcher = plugins.state as unknown as PluginWatcher;
		holdRead(join(dir, "package.json"));
		try {
			const applied = plugins.apply([noPages], context).then(
				() => "settled",
				() => "settled",
			);
			await reads.reached.promise;
			plugins.close();
			expect(watcher.tracked).toBe(0);
			reads.resume.resolve();
			expect(await applied).toBe("settled");
			expect(watcher.tracked).toBe(0);
		} finally {
			reads.resume.resolve();
			plugins.close();
		}
	});
});

describe("discovery follows the sweep's rules (D207, D210; ERNDL-1294 round 10)", () => {
	const WEB = { web: { platform: "browser", hostPackages: [] } } as const;
	const noPages: RolloutStep = { name: "web", kinds: ["web"], reload: async () => ({ hosts: [] }) };

	/** The component over `roots` (web facets only), what it reported, and the names its web set ships. */
	const over = (roots: readonly PluginRoot[], kinds: Readonly<Record<string, KindDefinition>> = WEB) => {
		const reported: PluginsError[] = [];
		const plugins = createPlugins({ roots, kinds, onError: (error) => reported.push(error) }, context);
		const names = async () => (await plugins.scripts("web", context)).map(({ plugin }) => plugin.name);
		return { plugins, reported, names };
	};

	/** The paths of the `compare_failed` reports among `reported`. */
	const unread = (reported: readonly PluginsError[]) =>
		reported.flatMap((error) => (error.kind === "compare_failed" ? [error.paths] : []));

	it("keeps a root's last complete listing when its discovery finds no descriptor, reporting the path once (Astra T114)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const manifest = join(await writePlugin(root, "p", { "web.ts": "export default 1;" }), "package.json");
			const gone = await writePlugin(root, "q", { "web.ts": "export default 2;" });
			const { plugins, reported, names } = over([root]);
			try {
				expect(await names()).toEqual(["p", "q"]);
				// `q` went too, but the root's listing has no answer: it keeps its last complete one, whole.
				rmSync(gone, { recursive: true });
				io.unavailable.add(`readFile ${manifest}`);
				const during = await plugins.apply([noPages], context);
				expect(during.stopped).toBeUndefined();
				expect(await names()).toEqual(["p", "q"]);
				expect(unread(reported)).toEqual([[manifest]]);
				io.unavailable.clear();
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["p"]);
				expect(unread(reported)).toEqual([[manifest]]);
			} finally {
				io.unavailable.clear();
				plugins.close();
			}
		});
	});

	it("keeps the set mark when a root's listing found no descriptor, until a discovery reads every root (Astra, round 10)", async () => {
		const dir = await realpath(await tempRoot());
		const [shipped, user] = [join(dir, "shipped"), join(dir, "user")];
		await writePlugin(shipped, "core", { "web.ts": "export default 0;" });
		mkdirSync(user);
		await settleFileEvents();
		const { plugins, reported, names } = over([{ path: shipped, required: true, installed: true }, user]);
		try {
			expect(await names()).toEqual(["core"]);
			await settleFileEvents();
			writeFileSync(join(user, "draft.web.ts"), "export default 1;");
			await settleFileEvents();
			await waitFor(() => expect(plugins.state.value.set).toBe(true));
			io.unavailable.add(`readdir ${user}`);
			await plugins.apply([noPages], context);
			expect(unread(reported)).toContainEqual([user]);
			expect(await names()).toEqual(["core"]);
			expect(plugins.state.value.set).toBe(true);
			io.unavailable.clear();
			await plugins.apply([noPages], context);
			expect(await names()).toEqual(["core", "draft"]);
			expect(plugins.state.value.set).toBe(false);
		} finally {
			io.unavailable.clear();
			plugins.close();
		}
	});

	it("takes no call that found no descriptor for a missing entry: a stat, a real path (D207)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "p", { "web.ts": "export default 1;" });
			const { plugins, reported, names } = over([root]);
			try {
				expect(await names()).toEqual(["p"]);
				for (const call of [`stat ${dir}`, `realpath ${root}`]) {
					io.unavailable.add(call);
					await plugins.apply([noPages], context);
					io.unavailable.clear();
					expect(await names()).toEqual(["p"]);
				}
				expect(unread(reported)).toEqual([[dir], [root]]);
			} finally {
				io.unavailable.clear();
				plugins.close();
			}
		});
	});

	it("fails a first discovery whose installed root found no descriptor, and lists it whole at the next use (Astra T356)", async () => {
		await deaf(async () => {
			const installed = join(await realpath(await tempRoot()), "shipped");
			const manifest = join(await writePlugin(installed, "p", { "web.ts": "export default 1;" }), "package.json");
			const { plugins, names } = over([{ path: installed, installed: true }]);
			try {
				io.unavailable.add(`readFile ${manifest}`);
				await expect(names()).rejects.toMatchObject({ code: "EMFILE" });
				io.unavailable.clear();
				await plugins.apply([noPages], context);
				expect(await names()).toEqual(["p"]);
			} finally {
				io.unavailable.clear();
				plugins.close();
			}
		});
	});

	for (const linkedFirst of [true, false]) {
		it(`rebuilds a plugin another root wins, its files unchanged: ${linkedFirst ? "the first root loses it" : "the first root gains it"} (Astra T158)`, async () => {
			await deaf(async () => {
				const dir = await realpath(await tempRoot());
				const [own, user] = [join(dir, "own"), join(dir, "user")];
				const shared = await writePlugin(dir, "p", { "web.ts": 'export default "v1";' });
				mkdirSync(own);
				mkdirSync(user);
				symlinkSync(shared, join(user, "p"), "dir");
				if (linkedFirst) symlinkSync(shared, join(own, "p"), "dir");
				const { plugins } = over([{ path: own, required: true }, user]);
				const shipped = async () => (await plugins.scripts("web", context)).map(({ plugin }) => plugin);
				try {
					expect((await shipped())[0]).toMatchObject({ root: linkedFirst ? own : user, required: linkedFirst });
					if (linkedFirst) unlinkSync(join(own, "p"));
					else symlinkSync(shared, join(own, "p"), "dir");
					const rolled = await plugins.apply([noPages], context);
					expect(rolled.stopped).toBeUndefined();
					expect((await shipped())[0]).toMatchObject({
						dir: shared,
						root: linkedFirst ? user : own,
						required: !linkedFirst,
					});
					writeFileSync(join(shared, "web.ts"), 'export default "v2";');
					await plugins.apply([noPages], context);
					const built = (await plugins.scripts("web", context))[0]!.built;
					expect(built.kind === "script" && built.source.includes('"v2"')).toBe(true);
				} finally {
					plugins.close();
				}
			});
		});
	}

	it("lets go of what a plugin's facet held once an installed root wins it (D207)", async () => {
		await deaf(async () => {
			const dir = await realpath(await tempRoot());
			const [user, installed] = [join(dir, "user"), join(dir, "shipped")];
			const shipped = await writePlugin(installed, "p", { "web.ts": 'export default "v1";' });
			mkdirSync(user);
			symlinkSync(shipped, join(user, "p"), "dir");
			const { plugins } = over([user, { path: installed, installed: true }]);
			// The component's marks are its watcher's.
			const watcher = plugins.state as unknown as PluginWatcher;
			const file = join(shipped, "web.ts");
			try {
				await plugins.scripts("web", context);
				unlinkSync(join(user, "p"));
				await plugins.apply([noPages], context);
				expect((await plugins.scripts("web", context))[0]!.plugin.root).toBe(installed);
				const held = watcher.tracked;
				reads.opens.clear();
				await plugins.apply([noPages], context);
				expect(reads.opens.get(file)).toBeUndefined();
				expect(watcher.tracked).toBe(held);
			} finally {
				plugins.close();
			}
		});
	});

	it("drops the install mark of a directory plugin replaced by a single-file plugin of its name (Astra T99)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "p", { "web.ts": "export default 1;" });
			const { plugins } = over([root]);
			try {
				await plugins.scripts("web", context);
				writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "p", dependencies: { marked: "1.0.0" } }));
				await plugins.apply([noPages], context);
				expect(plugins.state.value).toMatchObject({ install: ["p"] });
				rmSync(dir, { recursive: true });
				writeFileSync(join(root, "p.web.ts"), 'export default "single";');
				await plugins.apply([noPages], context);
				expect((await plugins.scripts("web", context))[0]!.plugin.layout).toBe("file");
				expect(plugins.state.value).toMatchObject({ install: [] });
			} finally {
				plugins.close();
			}
		});
	});

	it("takes a descriptor of the watcher's limiter for every discovery call: none while eight are held (Astra T256)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const base = await realpath(await tempRoot());
			await writePlugin(root, "p", { "web.ts": "export default 1;" });
			const files = Array.from({ length: 8 }, (_, index) => join(base, `${index}.ts`));
			for (const file of files) writeFileSync(file, "x");
			const plugins = createPlugins({ roots: [root], base: files, kinds: WEB, onError: () => {} }, context);
			let gates: ReturnType<typeof statGate>[] = [];
			try {
				await plugins.scripts("web", context);
				await plugins.changedBase(context);
				// The base files' stats of the next verify hold the limiter's eight descriptors.
				gates = files.map(statGate);
				const answer = plugins.changedBase(context);
				await Promise.all(gates.map(({ entered }) => entered));
				io.touched.length = 0;
				const built = plugins.build([], context);
				await new Promise((resolve) => setTimeout(resolve, 120));
				expect(io.touched.filter((path) => path.startsWith(root))).toEqual([]);
				for (const gate of gates) gate.release();
				await Promise.all([answer, built]);
				expect(io.touched.some((path) => path.startsWith(root))).toBe(true);
			} finally {
				for (const gate of gates) gate.release();
				plugins.close();
			}
		});
	});

	it("settles an apply closed during its discovery, and starts no discovery call after the close (Astra T374)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "p", { "web.ts": "export default 1;" });
			await writePlugin(root, "q", { "web.ts": "export default 2;" });
			const { plugins } = over([root]);
			try {
				await plugins.scripts("web", context);
				holdRead(join(dir, "package.json"));
				const applied = plugins.apply([noPages], context).then(
					() => "resolved",
					() => "rejected",
				);
				await reads.reached.promise;
				plugins.close();
				expect(await applied).toBe("rejected");
				io.touched.length = 0;
				reads.resume.resolve();
				await new Promise((resolve) => setTimeout(resolve, 50));
				expect(io.touched).toEqual([]);
			} finally {
				reads.resume.resolve();
				plugins.close();
			}
		});
	});

	it("settles a build closed during its discovery, a reload's as an apply's, and starts no discovery call after (D207)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "p", { "web.ts": "export default 1;" });
			await writePlugin(root, "q", { "web.ts": "export default 2;" });
			const { plugins } = over([root]);
			try {
				await plugins.scripts("web", context);
				holdRead(join(dir, "package.json"));
				const built = plugins.build([], context).then(
					() => "resolved",
					() => "rejected",
				);
				await reads.reached.promise;
				plugins.close();
				expect(await built).toBe("rejected");
				io.touched.length = 0;
				reads.resume.resolve();
				await new Promise((resolve) => setTimeout(resolve, 50));
				expect(io.touched).toEqual([]);
			} finally {
				reads.resume.resolve();
				plugins.close();
			}
		});
	});

	it("lists the roots once for first uses of several kinds at once (Astra T297)", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "p", { "web.ts": "export default 1;", "worker.ts": "" });
			const { plugins } = over([root], {
				web: { platform: "browser", hostPackages: [] },
				worker: { platform: "node", hostPackages: [] },
			});
			try {
				holdRead(join(dir, "package.json"));
				io.calls.length = 0;
				const web = plugins.scripts("web", context);
				await reads.reached.promise;
				const worker = plugins.scripts("worker", context);
				reads.resume.resolve();
				await Promise.all([web, worker]);
				// One discovery: one real path of the root (the file watcher's scans take none).
				expect(io.calls.filter((call) => call === `realpath ${root}`)).toHaveLength(1);
			} finally {
				reads.resume.resolve();
				plugins.close();
			}
		});
	});

	it("compares two discoveries by name in linear work: no scan of the earlier plugins per plugin (Astra T403)", async () => {
		const counts: number[] = [];
		await deaf(async () => {
			for (const size of [16, 32]) {
				const root = await realpath(await tempRoot());
				for (let index = 0; index < size; index++) {
					await writePlugin(root, `p${index}`, { "web.ts": "export default 1;" });
				}
				const { plugins } = over([root]);
				try {
					await plugins.scripts("web", context);
					let count = 0;
					for (const plugin of plugins.discovery.plugins) {
						const { name } = plugin;
						Object.defineProperty(plugin, "name", {
							get: () => {
								count++;
								return name;
							},
						});
					}
					expect((await plugins.build([], context)).facets).toEqual([]);
					counts.push(count);
				} finally {
					plugins.close();
				}
			}
		});
		// The same few reads of each earlier plugin's name per build at both sizes (the build's own comparison, and what
		// still runs): linear, no scan per plugin.
		expect(counts[1]).toBe(counts[0]! * 2);
		expect(counts[0]).toBeLessThanOrEqual(16 * 2);
	});
});

describe("current sets (slice 10 D11)", () => {
	it("scripts(kind): built on first use; a build changes no set; a rollout applies it right before a step of its kind", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		await writePlugin(root, "b", { "server.ts": "export default { setup: () => {} };" });
		const { plugins } = await component(root);
		const digests = async () =>
			(await plugins.scripts("worker", context)).map(({ plugin, built }) => [
				plugin.name,
				built.kind === "script" ? built.digest.slice(0, 8) : built.kind,
			]);
		const first = await digests();
		expect(first.map(([name]) => name)).toEqual(["a"]);
		await itemPlugin(root, "a", "a2");
		const built = await plugins.build(["a"], context);
		expect(await digests()).toEqual(first);
		const rejecting: RolloutStep = {
			name: "server",
			kinds: ["server"],
			reload: async () => {
				throw new Error("closed");
			},
		};
		const shipped: RolloutStep = { name: "workers", kinds: ["worker"], reload: async () => ({ hosts: [] }) };
		await plugins.rollout([rejecting, shipped], built, context);
		expect(await digests()).toEqual(first);
		await plugins.rollout([shipped], built, context);
		expect(await digests()).not.toEqual(first);
		plugins.close();
	});

	it("first uses at once share one making: each facet is built once, not once per caller (Astra S4)", async () => {
		const root = await tempRoot();
		for (const dir of ["a", "b", "c"]) await itemPlugin(root, dir, dir);
		const { plugins } = await component(root);
		const before = builds.count;
		// A server's start resuming eight working sessions: each worker's start asks for the worker set at once.
		const sets = await Promise.all(Array.from({ length: 8 }, () => plugins.scripts("worker", context)));
		expect(builds.count - before).toBe(3);
		for (const set of sets) expect(set.map(({ built }) => built)).toEqual(sets[0]!.map(({ built }) => built));
		plugins.close();
	});

	it("forgets a first making that failed: the next use makes the set again", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a");
		const { plugins } = await component(root);
		builds.fail = true;
		await expect(plugins.scripts("worker", context)).rejects.toThrow("the build service is gone");
		expect((await plugins.scripts("worker", context)).map(({ plugin }) => plugin.name)).toEqual(["a"]);
		plugins.close();
	});

	// Opus S5 and Astra S1, review round 3 of ERNDL-954: the making ran in the first caller's context, so one start going
	// away failed every start waiting for the same first build, and a waiter going away kept its abort listener.
	it("a first use going away fails only its own wait, first or second, and leaves no abort listener", async () => {
		for (const first of [true, false]) {
			const root = await tempRoot();
			await itemPlugin(root, "a", "a");
			const { plugins } = await component(root);
			const gone = new AbortController();
			const staying = new AbortController();
			const waiting = withAbortSignal(gone.signal, context);
			const healthy = withAbortSignal(staying.signal, context);
			const [one, two] = first
				? [plugins.scripts("worker", waiting), plugins.scripts("worker", healthy)]
				: [plugins.scripts("worker", healthy), plugins.scripts("worker", waiting)];
			gone.abort(new Error("the hold ended"));
			const [left, stayed] = first ? [one, two] : [two, one];
			await expect(left).rejects.toThrow("the hold ended");
			expect((await stayed).map(({ plugin }) => plugin.name)).toEqual(["a"]);
			expect(getEventListeners(staying.signal, "abort")).toEqual([]);
			plugins.close();
		}
	});

	it("a close aborts a first making under way", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a");
		const { plugins } = await component(root);
		const making = plugins.scripts("worker", context);
		plugins.close();
		await expect(making).rejects.toThrow("plugins: the component closed");
	});

	// Astra S2, review round 4 of ERNDL-954: with discovery and the builds done already, the making had nothing left to
	// check its abort at, and published the current set after the close.
	it("a close aborts a first making whose builds are done, and publishes no current set", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a");
		const { plugins } = await component(root);
		await plugins.build([], context);
		const making = plugins.scripts("worker", context);
		plugins.close();
		await expect(making).rejects.toThrow("plugins: the component closed");
		expect(plugins.current("worker")).toBeUndefined();
	});
});

describe("installs through the component", () => {
	it("clears the plugin's install mark and dirties it", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const tools = await tempRoot();
		await writeFiles(tools, { "npm.mjs": "process.exit(0);" });
		const reported: unknown[] = [];
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: kindsOf(HOST_PACKAGES),
				install: { npmCommand: [process.execPath, join(tools, "npm.mjs")] },
				onError: (error) => reported.push(error),
			},
			context,
		);
		await settleFileEvents();
		await plugins.build([], context);
		await writeFile(join(root, "a", "package.json"), JSON.stringify({ type: "module", dependencies: {} }));
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value).toMatchObject({ install: ["a"] }));
		await settleFileEvents();
		await plugins.installDependencies("a", context);
		expect(plugins.state.value).toMatchObject({ install: [], dirty: ["a"] });
		expect(reported).toEqual([]);
		plugins.close();
	});

	it("installs a repository's one package.json once: every plugin sharing its install top clears and is dirty", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify({ chord: { plugins: ["polls", "stats"] } }),
			"polls/server.ts": "export default { setup: () => {} };",
			"stats/server.ts": "export default { setup: () => {} };",
		});
		await itemPlugin(root, "other", "o1");
		const tools = await tempRoot();
		await writeFiles(tools, {
			"npm.mjs": `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(join(tools, "runs"))}, process.cwd() + "\\n");`,
		});
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: kindsOf(HOST_PACKAGES),
				install: { npmCommand: [process.execPath, join(tools, "npm.mjs")] },
				onError: () => {},
			},
			context,
		);
		await settleFileEvents();
		await plugins.build([], context);
		await writeFile(
			join(root, "suite", "package.json"),
			JSON.stringify({ dependencies: {}, chord: { plugins: ["polls", "stats"] } }),
		);
		await waitFor(() => expect(plugins.state.value).toMatchObject({ install: ["suite/polls", "suite/stats"] }));
		await plugins.installDependencies("suite/stats", context);
		expect(plugins.state.value).toMatchObject({ install: [], dirty: ["suite/polls", "suite/stats"] });
		expect(readFileSync(join(tools, "runs"), "utf8")).toBe(`${await realpath(join(root, "suite"))}\n`);
		plugins.close();
	});

	it("counts the bytes an install read as installed: the next apply asks no install for them, a later edit asks again", async () => {
		const root = await tempRoot();
		const manifest = { chord: { plugins: ["a", "b"] } };
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify(manifest),
			"a/web.ts": "export default 1;",
			"b/web.ts": "export default 2;",
		});
		await settleFileEvents();
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: { web: { platform: "browser", hostPackages: [] } },
				install: { npmCommand: [process.execPath, "-e", "process.exit(0)", "--"] },
				onError: () => {},
			},
			context,
		);
		await plugins.scripts("web", context);
		await settleFileEvents();
		await writeFile(join(root, "suite", "package.json"), JSON.stringify({ ...manifest, dependencies: {} }));
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value.install).toEqual(["suite/a", "suite/b"]));
		// macOS FSEvents may deliver the edit again, later: during the install's discovery it would keep the mark.
		await settleFileEvents();
		await plugins.installDependencies("suite/a", context);
		expect(plugins.state.value.install).toEqual([]);
		await plugins.apply([NO_PAGES], context);
		expect(plugins.state.value.install).toEqual([]);
		await writeFile(join(root, "suite", "package.json"), JSON.stringify({ ...manifest, dependencies: { x: "1" } }));
		await plugins.apply([NO_PAGES], context);
		expect(plugins.state.value.install).toEqual(["suite/a", "suite/b"]);
		plugins.close();
	});

	it("clears the mark its own discovery made for the bytes it installed, the event not delivered yet", async () => {
		await deaf(async () => {
			const root = await tempRoot();
			await writeFiles(root, {
				"a/package.json": JSON.stringify({ dependencies: {} }),
				"a/web.ts": "export default 1;",
			});
			const plugins = createPlugins(
				{
					roots: [root],
					kinds: { web: { platform: "browser", hostPackages: [] } },
					install: { npmCommand: [process.execPath, "-e", "process.exit(0)", "--"] },
					onError: () => {},
				},
				context,
			);
			await plugins.scripts("web", context);
			await writeFiles(root, { "a/package.json": JSON.stringify({ dependencies: {}, description: "updated" }) });
			await plugins.installDependencies("a", context);
			expect(plugins.state.value.install).toEqual([]);
			plugins.close();
		});
	});

	it("keeps the mark of an edit made while the install ran", async () => {
		const root = await tempRoot();
		await writeFiles(root, {
			"a/package.json": JSON.stringify({ dependencies: {} }),
			"a/web.ts": "export default 1;",
		});
		const tools = await tempRoot();
		const manifest = join(await realpath(root), "a", "package.json");
		await writeFiles(tools, {
			"npm.mjs": `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(manifest)}, '{"dependencies":{"x":"1"}}');`,
		});
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: { web: { platform: "browser", hostPackages: [] } },
				install: { npmCommand: [process.execPath, join(tools, "npm.mjs")] },
				onError: () => {},
			},
			context,
		);
		await plugins.scripts("web", context);
		await settleFileEvents();
		await plugins.installDependencies("a", context);
		await plugins.apply([NO_PAGES], context);
		expect(plugins.state.value.install).toEqual(["a"]);
		plugins.close();
	});

	it("fails a build that imports a dependency nothing installed, naming it, and marks no install at the start", async () => {
		const root = await tempRoot();
		await writeFiles(root, {
			"a/package.json": JSON.stringify({ dependencies: { "format-probe": "1" } }),
			"a/web.ts": 'export { format } from "format-probe";',
		});
		await settleFileEvents();
		const plugins = createPlugins(
			{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
			context,
		);
		const [built] = (await plugins.scripts("web", context)).map(({ built }) => built);
		expect(built?.kind === "failed" ? built.errors.join(" ") : built).toContain('Could not resolve "format-probe"');
		expect(plugins.state.value.install).toEqual([]);
		plugins.close();
	});

	it("rebuilds every facet that bundled a package from the top an install ran at, a copied file's import too", async () => {
		const root = await tempRoot();
		await writeFiles(root, {
			"consumer/web.ts": 'export { value } from "../producer/contract.ts";',
			"producer/package.json": JSON.stringify({ dependencies: { format: "1" } }),
			"producer/web.ts": "export default 1;",
			"producer/contract.ts": 'export { value } from "format";',
		});
		await writePackage(join(root, "producer"), "format", { "index.js": 'export const value = "version_A";' });
		const install =
			'require("node:fs").writeFileSync("node_modules/format/index.js", \'export const value = "version_B";\')';
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: { web: { platform: "browser", hostPackages: [] } },
				install: { npmCommand: [process.execPath, "-e", install, "--"] },
				onError: () => {},
			},
			context,
		);
		const consumer = async () => {
			const built = (await plugins.scripts("web", context)).find(({ plugin }) => plugin.name === "consumer")!.built;
			return built.kind === "script" ? built.source : built.errors.join("; ");
		};
		expect(await consumer()).toContain("version_A");
		await plugins.installDependencies("producer", context);
		await plugins.apply([NO_PAGES], context);
		expect(await consumer()).toContain("version_B");
		plugins.close();
	});
});

describe("installs made outside the component (acceptInstall)", () => {
	/** An npm that fails: `acceptInstall` never runs it. */
	const FAILING_NPM = { npmCommand: [process.execPath, "-e", "process.exit(1)", "--"] };
	/** A judge accepting every install. */
	const ACCEPT_ALL = async () => true;

	it("credits every plugin sharing a top the judge accepts and dirties them, running no npm", async () => {
		const root = await tempRoot();
		const manifest = { chord: { plugins: ["polls", "stats"] } };
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify(manifest),
			"polls/server.ts": "export default { setup: () => {} };",
			"stats/server.ts": "export default { setup: () => {} };",
		});
		await itemPlugin(root, "other", "o1");
		const reported: unknown[] = [];
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: kindsOf(HOST_PACKAGES),
				install: FAILING_NPM,
				onError: (error) => reported.push(error),
			},
			context,
		);
		await settleFileEvents();
		await plugins.build([], context);
		await writeFile(join(root, "suite", "package.json"), JSON.stringify({ ...manifest, dependencies: {} }));
		await waitFor(() => expect(plugins.state.value).toMatchObject({ install: ["suite/polls", "suite/stats"] }));
		// macOS FSEvents may deliver the edit again, later: during the discovery it would keep the mark.
		await settleFileEvents();
		const asked: { top: string; sharers: string[] }[] = [];
		await plugins.acceptInstall(async (top, sharers) => {
			asked.push({ top, sharers: sharers.map(({ name }) => name) });
			return true;
		}, context);
		expect(asked).toEqual([{ top: join(await realpath(root), "suite"), sharers: ["suite/polls", "suite/stats"] }]);
		expect(plugins.state.value).toMatchObject({ install: [], dirty: ["suite/polls", "suite/stats"] });
		expect(reported).toEqual([]);
		plugins.close();
	});

	it("judges with every sharer, an excluded one too, and leaves a refused top marked", async () => {
		const root = await tempRoot();
		const manifest = { chord: { plugins: ["on", "off"] } };
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify(manifest),
			"on/server.ts": "export default { setup: () => {} };",
			"off/server.ts": "export default { setup: () => {} };",
		});
		await writeFiles(join(root, "other"), {
			"package.json": "{}",
			"server.ts": "export default { setup: () => {} };",
		});
		const exclude: PluginChoice = { kind: "exclude", reason: "off" };
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: kindsOf(HOST_PACKAGES),
				install: FAILING_NPM,
				select: async () => new Map([["suite/off", exclude]]),
				onError: () => {},
			},
			context,
		);
		await settleFileEvents();
		await plugins.build([], context);
		await writeFile(join(root, "suite", "package.json"), JSON.stringify({ ...manifest, dependencies: {} }));
		await waitFor(() => expect(plugins.state.value).toMatchObject({ install: ["suite/on"] }));
		await settleFileEvents();
		const asked: string[][] = [];
		await plugins.acceptInstall(async (_top, sharers) => {
			asked.push(sharers.map(({ name }) => name).sort());
			return false;
		}, context);
		// "other" asks no install: it is not judged.
		expect(asked).toEqual([["suite/off", "suite/on"]]);
		expect(plugins.state.value).toMatchObject({ install: ["suite/on"], dirty: [] });
		plugins.close();
	});

	it("rebuilds every facet that bundled a package from that top, from node_modules as it is now", async () => {
		const root = await tempRoot();
		await writeFiles(root, {
			"consumer/web.ts": 'export { value } from "../producer/contract.ts";',
			"producer/package.json": JSON.stringify({ dependencies: { format: "1" } }),
			"producer/web.ts": 'export { value as default } from "format";',
			"producer/contract.ts": 'export { value } from "format";',
		});
		await writePackage(join(root, "producer"), "format", { "index.js": 'export const value = "version_A";' });
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: { web: { platform: "browser", hostPackages: [] } },
				install: FAILING_NPM,
				onError: () => {},
			},
			context,
		);
		const sources = async () =>
			(await plugins.scripts("web", context)).map(({ plugin, built }) =>
				built.kind === "script" ? `${plugin.name}: ${built.source}` : built.errors.join("; "),
			);
		expect((await sources()).filter((source) => source.includes("version_A"))).toHaveLength(2);
		// The author's own install: nothing under node_modules is watched, so only `acceptInstall` makes it count.
		await writeFile(join(root, "producer", "package.json"), JSON.stringify({ dependencies: { format: "2" } }));
		await writeFile(
			join(root, "producer", "node_modules", "format", "index.js"),
			'export const value = "version_B";',
		);
		await settleFileEvents();
		await plugins.apply([NO_PAGES], context);
		expect((await sources()).filter((source) => source.includes("version_B"))).toHaveLength(0);
		await plugins.acceptInstall(ACCEPT_ALL, context);
		expect(plugins.state.value.dirty).toEqual(["consumer", "producer"]);
		await plugins.apply([NO_PAGES], context);
		expect((await sources()).filter((source) => source.includes("version_B"))).toHaveLength(2);
		expect(plugins.state.value).toMatchObject({ install: [], dirty: [] });
		plugins.close();
	});

	it("accepts an edit the watcher did not report yet: the discovery's bytes count", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "a", { "web.ts": "export default 1;" }, { dependencies: {} });
			const plugins = createPlugins(
				{
					roots: [root],
					kinds: { web: { platform: "browser", hostPackages: [] } },
					install: FAILING_NPM,
					onError: () => {},
				},
				context,
			);
			await plugins.scripts("web", context);
			writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: {}, description: "first" }));
			await plugins.acceptInstall(ACCEPT_ALL, context);
			expect(plugins.state.value).toMatchObject({ install: [], dirty: ["a"] });
			plugins.close();
		});
	});

	it("keeps the mark of an edit made while its discovery ran: the bytes it read count, the next apply asks again", async () => {
		await deaf(async () => {
			const root = await realpath(await tempRoot());
			const dir = await writePlugin(root, "a", { "web.ts": "export default 1;" }, { dependencies: {} });
			const plugins = createPlugins(
				{
					roots: [root],
					kinds: { web: { platform: "browser", hostPackages: [] } },
					install: FAILING_NPM,
					onError: () => {},
				},
				context,
			);
			await plugins.scripts("web", context);
			const edited = async (description: string) => {
				writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: {}, description }));
				await plugins.apply([NO_PAGES], context);
				expect(plugins.state.value.install).toEqual(["a"]);
			};
			await edited("first");
			await plugins.acceptInstall(ACCEPT_ALL, context);
			expect(plugins.state.value.install).toEqual([]);
			await edited("second");
			holdRead(join(dir, "package.json"));
			try {
				const accepting = plugins.acceptInstall(ACCEPT_ALL, context);
				await reads.reached.promise;
				writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: { x: "1" } }));
				reads.resume.resolve();
				await accepting;
				await plugins.apply([NO_PAGES], context);
				expect(plugins.state.value.install).toEqual(["a"]);
			} finally {
				reads.resume.resolve();
				plugins.close();
			}
		});
	});

	it("a second sharer does not accept a later edit of the same top", async () => {
		const root = await tempRoot();
		const file = join(root, "suite", "package.json");
		const manifest = (version: string) => JSON.stringify({ chord: { plugins: ["a", "b"] }, version });
		await writeFiles(join(root, "suite"), {
			"package.json": manifest("1"),
			"a/server.ts": "export default { setup: () => {} };",
			"b/server.ts": "export default { setup: () => {} };",
		});
		let discoveries = 0;
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: kindsOf(HOST_PACKAGES),
				install: FAILING_NPM,
				onError: () => {},
				// The second discovery, acceptInstall's: an edit lands after it read the package.
				select: async () => {
					if (++discoveries === 2) await writeFile(file, manifest("3"));
					return new Map();
				},
			},
			context,
		);
		await settleFileEvents();
		await plugins.build([], context);
		await writeFile(file, manifest("2"));
		await waitFor(() => expect(plugins.state.value.install).toHaveLength(2));
		let judged = 0;
		await plugins.acceptInstall(async () => {
			judged += 1;
			return true;
		}, context);
		expect({ discoveries, judged, install: plugins.state.value.install }).toEqual({
			discoveries: 2,
			judged: 1,
			install: ["suite/a", "suite/b"],
		});
		plugins.close();
	});

	it("a caller's abort while judging one top never starts the next judge", async () => {
		const root = await tempRoot();
		const names = ["one", "two", "three"];
		for (const name of names)
			await writeFiles(join(root, name), { "package.json": "{}", "server.ts": "export default { setup() {} };" });
		const plugins = createPlugins(
			{ roots: [root], kinds: kindsOf(HOST_PACKAGES), install: FAILING_NPM, onError: () => {} },
			context,
		);
		try {
			await settleFileEvents();
			await plugins.build([], context);
			for (const name of names) await writeFile(join(root, name, "package.json"), '{"version":"2.0.0"}');
			await waitFor(() => expect(plugins.state.value.install).toHaveLength(3));
			await settleFileEvents();
			const controller = new AbortController();
			const second = Promise.withResolvers<void>();
			const resume = Promise.withResolvers<boolean>();
			const asked: string[] = [];
			const accepting = plugins.acceptInstall(
				async (_top, sharers) => {
					asked.push(sharers[0]!.name);
					if (asked.length === 1) return true;
					second.resolve();
					return resume.promise;
				},
				withAbortSignal(controller.signal, context),
			);
			await second.promise;
			controller.abort(new Error("left"));
			await expect(accepting).rejects.toThrow("left");
			resume.resolve(true);
			// The first top's credit was committed before the abort: it stays.
			await waitFor(() =>
				expect(plugins.state.value.install).toEqual(names.filter((name) => name !== asked[0]).sort()),
			);
			expect(asked).toHaveLength(2);
		} finally {
			plugins.close();
		}
	});
});

/** A rollout step for browser builds that ships nothing: an apply's pages. */
const NO_PAGES = { name: "web", kinds: ["web"], reload: async () => ({ hosts: [] }) };

describe("the app's API, required roots and installs (slice 12 §1, §5)", () => {
	it("checks plugins' imports against the app's API, and its required root makes load reject", async () => {
		const app = await tempRoot();
		const user = await tempRoot();
		const facet = (version: string) =>
			`import { defineFacet } from "@acme/app/${version}";\nexport default defineFacet(() => {});`;
		await writePlugin(app, "core", { "worker.ts": facet("v3") });
		await writePlugin(app, "old", { "worker.ts": facet("v1") });
		await writePlugin(user, "mine", { "worker.ts": facet("v1") });
		const modules = { "@acme/app/v3": { defineFacet } };
		const plugins = createPlugins(
			{
				roots: [{ path: app, required: true }, user],
				api: { name: "@acme/app", versions: ["v3"] },
				kinds: kindsOf(modules),
				onError: () => {},
			},
			context,
		);
		const host = createHost({ onError: () => {} });
		const error = await rejection(plugins.load(host, { kind: "worker", core: [], modules }, context));
		expect(error).toMatchObject({ name: "PluginError" });
		expect((error as PluginError).required.map(({ plugin }) => plugin)).toEqual(["old"]);
		expect((error as PluginError).failed.map(({ plugin }) => plugin).sort()).toEqual(["mine", "old"]);
		expect(String((error as PluginError).required[0]!.error)).toContain(
			'"@acme/app/v1": @acme/app/v1 is not available: this app provides v3',
		);
		await host.close(context);
		plugins.close();
	});

	it("rejects load when a required root is missing, holds a broken package or loses a name to an earlier root (Opus M3)", async () => {
		const facet = 'import { defineFacet } from "@earendil-works/chord";\nexport default defineFacet(() => {});';
		const broken = await tempRoot();
		await writePlugin(broken, "core", { "server.ts": facet });
		await writeFile(join(broken, "core", "package.json"), "{ not json");
		const user = await tempRoot();
		const app = await tempRoot();
		await writePlugin(user, "core", { "server.ts": facet });
		await writePlugin(app, "core", { "server.ts": facet });
		const cases = [
			{ roots: [{ path: broken, required: true }], problem: /package\.json: / },
			{ roots: [{ path: join(broken, "missing"), required: true }], problem: /the required root does not exist/ },
			{ roots: [user, { path: app, required: true }], problem: /plugin "core" is in .* already/ },
		];
		for (const { roots, problem } of cases) {
			const plugins = createPlugins({ roots, kinds: kindsOf(HOST_PACKAGES), onError: () => {} }, context);
			const host = createHost({ onError: () => {} });
			const error = await rejection(
				plugins.load(host, { kind: "server", core: [], modules: HOST_PACKAGES }, context),
			);
			expect(error).toMatchObject({ name: "PluginError" });
			expect((error as PluginError).problems.map(({ error: why }) => why)).toEqual([expect.stringMatching(problem)]);
			await host.close(context);
			plugins.close();
		}
	});

	it("installs a plugin into one of its roots and marks set; refuses a directory that is no root", async () => {
		const root = await tempRoot();
		const repository = await gitRepository(
			"hello",
			{ "package.json": JSON.stringify({ name: "@bob/hello" }), "worker.ts": "export default { setup: () => {} };" },
			"v1",
		);
		const tools = await tempRoot();
		await writeFiles(tools, { "npm.mjs": "process.exit(0);" });
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: kindsOf(HOST_PACKAGES),
				install: { npmCommand: [process.execPath, join(tools, "npm.mjs")] },
				onError: () => {},
			},
			context,
		);
		await plugins.build([], context);
		expect(await plugins.installPlugin({ kind: "git", git: repository.url, ref: "v1" }, root, context)).toEqual([
			"hello",
		]);
		expect(plugins.state.value).toMatchObject({ set: true });
		const built = await plugins.build([], context);
		expect(Object.keys(built.plugins)).toEqual(["hello"]);
		expect(
			await rejection(plugins.installPlugin({ kind: "git", git: repository.url, ref: "v1" }, tools, context)),
		).toMatchObject({
			message: `plugins.installPlugin: ${tools} is not one of the roots`,
		});
		plugins.close();
	});

	/** The running API, or the one a plugin written for release `3.1` gets: `VOTES` was `VOTES_V1` then. */
	const WRITTEN_FOR = [
		{ plugin: "a plugin of another root that copied a file the API publishes", releaseOf: undefined, votes: 1 },
		{
			plugin: "one that gets an older release's name of that file",
			releaseOf: async () => ({ name: "3.1", moved: { "./v3/polls": { VOTES: "VOTES_V1" } } }),
			votes: 10,
		},
	];

	it.each(WRITTEN_FOR)("rebuilds $plugin, at one apply after its edit (ERNDL-1704)", async ({ releaseOf, votes }) => {
		// The app's package: its plugins' root and, through an `exports` pattern, their contracts as `@acme/app/v3/<p>`.
		const app = await realpath(await tempRoot());
		const contract = (votes: number) =>
			[
				'import { constant, defineFacet, int, local } from "@acme/app/v3";',
				`export const VOTES = ${votes};`,
				`export const VOTES_V1 = ${votes * 10};`,
				'export const Tally = local("polls.tally", { version: 1, params: {}, members: { votes: int() } });',
			].join("\n");
		await writeFiles(app, {
			"package.json": JSON.stringify({
				name: "@acme/app",
				exports: { "./v3/*": { source: "./plugins/*/contract.ts", default: "./dist/plugins/*/contract.js" } },
			}),
			"plugins/package.json": JSON.stringify({ chord: { plugins: ["*"] } }),
			"plugins/polls/contract.ts": contract(1),
			"plugins/polls/worker.ts": [
				'import { constant, defineFacet } from "@acme/app/v3";',
				'import { Tally, VOTES } from "./contract.ts";',
				"export default defineFacet((host) => host.serve(Tally, () => ({ votes: constant(VOTES) })));",
			].join("\n"),
		});
		const user = await tempRoot();
		await writePlugin(user, "shower", {
			"worker.ts": [
				'import { defineFacet, local, str } from "@acme/app/v3";',
				'import { Tally, VOTES } from "@acme/app/v3/polls";',
				'const Shown = local("c.shown", { version: 1, params: {}, members: { label: str() } });',
				"export default defineFacet((host) => host.serve(Shown, (_, self) => ({",
				'  label: self.derive([self.get(Tally, {}).votes], ([votes]) => VOTES + " " + votes),',
				"})));",
			].join("\n"),
		});
		const Shown = local("c.shown", { version: 1, params: {}, members: { label: str() } });
		const modules = { "@acme/app/v3": HOST_PACKAGES["@earendil-works/chord"]! };
		await settleFileEvents();
		const plugins = createPlugins(
			{
				roots: [join(app, "plugins"), user],
				api: {
					name: "@acme/app",
					versions: ["v3"],
					files: {
						dir: app,
						modules: ["worker"],
						conditions: ["source"],
						...(releaseOf === undefined ? {} : { releaseOf }),
					},
				},
				kinds: kindsOf(modules),
				onError: () => {},
			},
			context,
		);
		await settleFileEvents();
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules }, context);
		const shown = await host.get(Shown, {}, context);
		expect(shown.label.value).toBe(`${votes} 1`);
		await writeFile(join(app, "plugins", "polls", "contract.ts"), contract(2));
		// Both readers of the edited file: its own plugin and the other root's copy.
		await waitFor(() => expect(plugins.state.value.dirty).toEqual(["polls", "shower"]));
		const rolled = await plugins.apply([plugins.step("worker", host)], context);
		expect(reportOf(rolled.steps[0]!.hosts).plugins.changed).toEqual(["polls", "shower"]);
		await waitFor(() => expect(shown.label.value).toBe(`${votes * 2} 2`));
		await host.close(context);
		plugins.close();
	});
});

describe("plugins whose files move, and removed plugins (slice 12 fix round 2, Sol)", () => {
	it("rebuilds a single-file plugin that gains a same-named directory (the directory wins) without being named", async () => {
		const root = await tempRoot();
		const facet = (label: string) =>
			[
				'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
				'const Item = local("test.hello", { version: 1, params: {}, members: { label: str() } });',
				`export default defineFacet((host) => host.serve(Item, () => ({ label: constant(${JSON.stringify(label)}) })));`,
			].join("\n");
		await writeFiles(root, { "hello.worker.ts": facet("from a file") });
		const { plugins } = await component(root);
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
		const Hello = local("test.hello", { version: 1, params: {}, members: { label: str() } });
		expect((await host.get(Hello, {}, context)).label.value).toBe("from a file");
		await writePlugin(root, "hello", { "worker.ts": facet("from a directory") });
		await waitFor(() => expect(plugins.state.value.set).toBe(true));
		const built = await plugins.build([], context);
		expect(Object.keys(built.plugins)).toEqual(["hello"]);
		await plugins.rollout([plugins.step("worker", host)], built, context);
		expect((await host.get(Hello, {}, context)).label.value).toBe("from a directory");
		await host.close(context);
		plugins.close();
	});

	it("forgets what a removed plugin's builds read: a change there no longer dirties it", async () => {
		const root = await tempRoot();
		await writePlugin(root, "contracts", { "contract.ts": "export const c = 1;" });
		await writePlugin(root, "user", {
			"worker.ts": 'import { c } from "../contracts/contract.ts";\nexport default { setup: () => c };',
		});
		const { plugins } = await component(root);
		await plugins.build(["user"], context);
		await rm(join(root, "user"), { recursive: true });
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value).toMatchObject({ set: true }));
		// The removal rolled out (no host here): its mark clears.
		await plugins.rollout([], await plugins.build([], context), context);
		expect(plugins.state.value.dirty).toEqual([]);
		await writeFile(join(root, "contracts", "contract.ts"), "export const c = 2;");
		await settleFileEvents();
		// The edit is seen by a verify: what no running facet read dirties nothing.
		await plugins.changedBase(context);
		expect(plugins.state.value.dirty).toEqual([]);
		plugins.close();
	});

	// ERNDL-1548 (ERNDL-1542 round 1, Astra 6): one content digest, another directory for `pluginFile`.
	it("moves a plugin whose winning root's copy is removed to the next root's, its identical script evaluated for the new directory", async () => {
		const [first, second] = [await tempRoot(), await tempRoot()];
		const source = [
			'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
			'import { pluginFile } from "@earendil-works/chord/plugins";',
			'const Notes = local("test.notes", { version: 1, params: {}, members: { file: str() } });',
			'export default defineFacet((host) => host.serve(Notes, () => ({ file: constant(pluginFile("notes.txt")) })));',
		].join("\n");
		for (const root of [first, second]) await writePlugin(root, "reader", { "worker.ts": source });
		await settleFileEvents();
		const plugins = createPlugins(
			{ roots: [first, second], kinds: kindsOf(HOST_PACKAGES), onError: () => {} },
			context,
		);
		const host = createHost({ onError: () => {} });
		const Notes = local("test.notes", { version: 1, params: {}, members: { file: str() } });
		await plugins.load(host, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
		expect((await host.get(Notes, {}, context)).file.value).toBe(join(await realpath(first), "reader", "notes.txt"));
		await rm(join(first, "reader"), { recursive: true });
		await plugins.apply([plugins.step("worker", host)], context);
		expect((await plugins.scripts("worker", context))[0]!.plugin.root).toBe(await realpath(second));
		expect((await host.get(Notes, {}, context)).file.value).toBe(join(await realpath(second), "reader", "notes.txt"));
		await host.close(context);
		plugins.close();
	});
});

describe("copied contracts and removed plugins (ERNDL-1292, D98 Q3, D60 Q-13)", () => {
	/** The polls plugin's contract file: a contract of version `version` and data labelled `label`. */
	const pollsContract = (version: number, label: string) =>
		[
			'import { int, local } from "@earendil-works/chord";',
			`export const Tally = local("polls.tally", { version: ${version}, params: {}, members: { votes: int() } });`,
			`export const PollsInfo = { name: "polls.poll", label: ${JSON.stringify(label)} };`,
		].join("\n");
	const Shown = local("c.shown", { version: 1, params: {}, members: { label: str() } });

	/** A facet serving `Shown`, labelled with the polls data's label and its contract's version (from its copy). */
	const showsPolls = [
		'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
		'import { PollsInfo, Tally } from "../polls/contract.ts";',
		'const Shown = local("c.shown", { version: 1, params: {}, members: { label: str() } });',
		'export default defineFacet((host) => host.serve(Shown, () => ({ label: constant(PollsInfo.label + " v" + Tally.version) })));',
	].join("\n");

	it("matches a copied contract by name across two importers' copies; one apply of it rebuilds both", async () => {
		const a = await tempRoot();
		await writePlugin(a, "polls", { "contract.ts": pollsContract(1, "first") });
		// Each importer inlines its own copy of the contract: the server of the contract and its user share no object.
		await writePlugin(a, "counter", {
			"worker.ts": [
				'import { constant, defineFacet } from "@earendil-works/chord";',
				'import { Tally } from "../polls/contract.ts";',
				"export default defineFacet((host) => host.serve(Tally, () => ({ votes: constant(Tally.version * 10) })));",
			].join("\n"),
		});
		await writePlugin(a, "shower", {
			"worker.ts": [
				'import { defineFacet, local, str } from "@earendil-works/chord";',
				'import { PollsInfo, Tally } from "../polls/contract.ts";',
				'const Shown = local("c.shown", { version: 1, params: {}, members: { label: str() } });',
				"export default defineFacet((host) => host.serve(Shown, (_, self) => ({",
				'  label: self.derive([self.get(Tally, {}).votes], ([votes]) => PollsInfo.label + " " + votes),',
				"})));",
			].join("\n"),
		});
		const { plugins } = await component(a);
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
		const copies = (await plugins.scripts("worker", context)).map(({ built }) =>
			built.kind === "script" ? built.copied.map((file) => basename(file)) : [],
		);
		expect(copies).toEqual([["contract.ts"], ["contract.ts"]]);
		const shown = await host.get(Shown, {}, context);
		expect(shown.label.value).toBe("first 10");
		await writeFile(join(a, "polls", "contract.ts"), pollsContract(2, "second"));
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value.dirty).toEqual(["counter", "shower"]));
		const rolled = await plugins.apply([plugins.step("worker", host)], context);
		expect(reportOf(rolled.steps[0]!.hosts).plugins.changed).toEqual(["counter", "shower"]);
		expect(failedNames(reportOf(rolled.steps[0]!.hosts))).toEqual([]);
		// The old attempt of the reader serves until its successor's request of the new contract binds (a restart).
		await waitFor(() => expect(shown.label.value).toBe("second 20"));
		await host.close(context);
		plugins.close();
	});

	it("builds again what copied a removed plugin's file, unnamed: it fails naming the file, keeps its facet, stays dirty", async () => {
		const a = await tempRoot();
		const facet = 'import { defineFacet } from "@earendil-works/chord";\nexport default defineFacet(() => {});';
		await writePlugin(a, "polls", { "contract.ts": pollsContract(1, "first"), "server.ts": facet });
		await writePlugin(a, "near", { "server.ts": showsPolls });
		const { plugins } = await component(a);
		const server = createHost({ onError: () => {} });
		await plugins.load(server, { kind: "server", core: [], modules: HOST_PACKAGES }, context);
		const steps = [plugins.step("server", server)];
		// The plugin goes with its folder: the readers rule builds and marks its reader though nothing named it (the
		// build runs before any event of the removal).
		rmSync(join(a, "polls"), { recursive: true });
		const built = await plugins.build(["polls"], context);
		expect(built.removed).toEqual(["polls"]);
		expect(built.facets.map((facet) => [facet.plugin, facet.kind === "failed" ? facet.errors : []])).toEqual([
			["near", [expect.stringMatching(/^server\.ts:2:34: Could not resolve "\.\.\/polls\/contract\.ts"/)]],
		]);
		const rolled = await plugins.rollout(steps, built, context);
		expect(rolled.steps.map(({ hosts }) => failedNames(reportOf(hosts)))).toEqual([["near"]]);
		expect((await server.get(Shown, {}, context)).label.value).toBe("first v1");
		expect(plugins.state.value.dirty).toEqual(["near"]);
		// The plugin returns: the next apply builds its reader again, and its mark clears.
		// The apply discovers it again whatever the scans saw: made again at once, a folder can keep its identity.
		await writePlugin(a, "polls", { "contract.ts": pollsContract(2, "back"), "server.ts": facet });
		await settleFileEvents();
		const back = await plugins.apply(steps, context);
		expect(back.steps.map(({ hosts }) => reportOf(hosts).plugins.changed)).toEqual([["near"]]);
		expect((await server.get(Shown, {}, context)).label.value).toBe("back v2");
		expect(plugins.state.value.dirty).toEqual([]);
		await server.close(context);
		plugins.close();
	});
});

/**
 * A worker facet showing the polls folder's copied contract file (not evaluated: the steps here have no hosts). The
 * folder holds no plugin: a repository of contracts, reported, its files the root's.
 */
const readerOf = (dir: string) => `import { title } from "../${dir}/contract.ts";\nexport default title;`;
const reader = readerOf("polls");
/** A contract file whose `title` is `text`. */
const titled = (text: string) => `export const title = ${JSON.stringify(text)};`;
/** A step of `worker` facets with no running hosts (a workers step with no sessions). */
const noHosts: RolloutStep = { name: "workers", kinds: ["worker"], reload: async () => ({ hosts: [] }) };

/** The component over `root`, and what `reader`'s current worker script shows (its value or its errors). */
async function readerComponent(root: string) {
	const { plugins } = await component(root);
	const shows = () => {
		const built = plugins.current("worker")?.find(({ plugin }) => plugin.name === "reader")?.built;
		if (built === undefined) return undefined;
		return built.kind === "script" ? /"(VALUE_\w+)"/.exec(built.source)?.[1] : built.errors.join("; ");
	};
	return { plugins, shows };
}

/** The `VALUE_*` that plugin `reader`'s current script of `kind` shows, `undefined` without a script. */
function showsOf(plugins: Plugins, kind: string): string | undefined {
	const built = plugins.current(kind)?.find(({ plugin }) => plugin.name === "reader")?.built;
	return built?.kind === "script" ? /"(VALUE_\w+)"/.exec(built.source)?.[1] : undefined;
}

/** A server and a worker step with no hosts, and the facets each was given, step after step. */
function recordingSteps(): { readonly steps: RolloutStep[]; readonly shipped: string[][] } {
	const shipped: string[][] = [];
	const steps: RolloutStep[] = ["server", "worker"].map((kind) => ({
		name: kind,
		kinds: [kind],
		reload: async (built) => {
			shipped.push(built.facets.map(({ facet }) => facet));
			return { hosts: [] };
		},
	}));
	return { steps, shipped };
}

describe("what keeps a copied file's readers current (ERNDL-1292 round 1, D113)", () => {
	for (const reached of ["a directory's index", "a forwarder's import"]) {
		it(`rebuilds a reader on apply when a linked directory it reached ${reached} through is retargeted (no event)`, async () => {
			await deaf(async () => {
				const root = await tempRoot();
				const forwarder = reached === "a forwarder's import";
				const versions = ["A", "B"].flatMap((version) => [
					[
						`shared/${version}/${forwarder ? "foo.ts" : "index.ts"}`,
						forwarder ? 'export { x } from "./value.ts";' : `export const x = "version_${version}";`,
					],
					[`shared/${version}/value.ts`, `export const x = "version_${version}";`],
				]);
				await writeFiles(root, {
					"package.json": JSON.stringify({ chord: { plugins: ["a"] } }),
					"a/web.ts": `export { x } from "${forwarder ? "../shared/current/foo.ts" : "../shared/current"}";`,
					...Object.fromEntries(versions),
				});
				symlinkSync("A", join(root, "shared", "current"), "dir");
				const plugins = createPlugins(
					{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
					context,
				);
				const code = async () => {
					const built = (await plugins.scripts("web", context))[0]!.built;
					return built.kind === "script" ? built.source : built.errors.join("; ");
				};
				expect(await code()).toContain("version_A");
				symlinkSync("B", join(root, "shared", "next"), "dir");
				replaceLink(join(root, "shared", "next"), join(root, "shared", "current"));
				await plugins.apply([NO_PAGES], context);
				expect(await code()).toContain("version_B");
				plugins.close();
			});
		});
	}

	it("rebuilds a reader on apply when a linked file it forwards through points elsewhere, the same bytes (no event)", async () => {
		await deaf(async () => {
			const root = await tempRoot();
			const forward = 'export { x } from "./value.ts";';
			await writeFiles(root, {
				"package.json": JSON.stringify({ chord: { plugins: ["a"] } }),
				"a/web.ts": 'export { x } from "../shared/current.ts";',
				"shared/A/forward.ts": forward,
				"shared/B/forward.ts": forward,
				"shared/A/value.ts": 'export const x = "version_A";',
				"shared/B/value.ts": 'export const x = "version_B";',
			});
			symlinkSync("A/forward.ts", join(root, "shared", "current.ts"));
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const code = async () => {
				const built = (await plugins.scripts("web", context))[0]!.built;
				return built.kind === "script" ? built.source : built.errors.join("; ");
			};
			expect(await code()).toContain("version_A");
			symlinkSync("B/forward.ts", join(root, "shared", "next.ts"));
			renameSync(join(root, "shared", "next.ts"), join(root, "shared", "current.ts"));
			await plugins.apply([NO_PAGES], context);
			expect(await code()).toContain("version_B");
			plugins.close();
		});
	});

	it("rebuilds a reader on apply when a linked directory whose same file imports a package points elsewhere (no event)", async () => {
		await deaf(async () => {
			const root = await tempRoot();
			const forward = 'export { x } from "format";';
			const manifest = JSON.stringify({ dependencies: { format: "1" } });
			await writeFiles(root, {
				"package.json": JSON.stringify({ chord: { plugins: ["a"] } }),
				"a/web.ts": 'export { x } from "../shared/current/foo.ts";',
				"shared/A/foo.ts": forward,
				"shared/B/foo.ts": forward,
				"shared/A/package.json": manifest,
				"shared/B/package.json": manifest,
			});
			for (const version of ["A", "B"]) {
				await writePackage(join(root, "shared", version), "format", {
					"index.js": `export const x = "version_${version}";`,
				});
			}
			symlinkSync("A", join(root, "shared", "current"), "dir");
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const code = async () => {
				const built = (await plugins.scripts("web", context))[0]!.built;
				return built.kind === "script" ? built.source : built.errors.join("; ");
			};
			expect(await code()).toContain("version_A");
			symlinkSync("B", join(root, "shared", "next"), "dir");
			replaceLink(join(root, "shared", "next"), join(root, "shared", "current"));
			await plugins.apply([NO_PAGES], context);
			expect(await code()).toContain("version_B");
			plugins.close();
		});
	});

	for (const imported of ["../shared/current.ts", "../shared/current"]) {
		it(`rebuilds a reader on apply when a linked file it imports as "${imported}" is retargeted`, async () => {
			const root = await tempRoot();
			await writeFiles(root, {
				"package.json": JSON.stringify({ chord: { plugins: ["reader"] } }),
				"reader/web.ts": `export { v } from "${imported}";`,
				"shared/v1.ts": 'export const v = "version_A";',
				"shared/v2.ts": 'export const v = "version_B";',
			});
			symlinkSync("v1.ts", join(root, "shared", "current.ts"));
			const plugins = createPlugins(
				{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
				context,
			);
			const built = async () => (await plugins.scripts("web", context))[0]!.built;
			const code = async () => {
				const facet = await built();
				return facet.kind === "script" ? facet.source : facet.errors.join("; ");
			};
			expect(await code()).toContain("version_A");
			// The link the import resolved through, as the resolution selected it (with its extension).
			const first = await built();
			expect(first.kind === "script" ? first.links : first).toEqual([
				join(await realpath(root), "shared", "current.ts"),
			]);
			symlinkSync("v2.ts", join(root, "shared", "next.ts"));
			renameSync(join(root, "shared", "next.ts"), join(root, "shared", "current.ts"));
			await plugins.apply([NO_PAGES], context);
			expect(await code()).toContain("version_B");
			plugins.close();
		});
	}

	it("keeps a failed reader dirty where no host reported its failure (a step without running hosts)", async () => {
		const a = await tempRoot();
		const polls = await writePlugin(a, "polls", { "contract.ts": titled("VALUE_FIRST") });
		await writePlugin(a, "reader", { "worker.ts": reader });
		const { plugins } = await readerComponent(a);
		await plugins.scripts("worker", context);
		rmSync(polls, { recursive: true });
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value.dirty).toEqual(["reader"]));
		const built = await plugins.build(plugins.state.value.dirty, context);
		expect(built.facets.map(({ plugin, kind }) => [plugin, kind])).toEqual([["reader", "failed"]]);
		const rolled = await plugins.rollout([noHosts], built, context);
		expect(rolled.steps).toEqual([{ name: "workers", hosts: [] }]);
		expect(plugins.state.value.dirty).toEqual(["reader"]);
		plugins.close();
	});

	it("keeps a save of a file a build reads for the first time, made before the build ends: the next apply takes it", async () => {
		const a = await tempRoot();
		const polls = await writePlugin(a, "polls", { "contract.ts": titled("VALUE_FIRST") });
		const dir = await writePlugin(a, "reader", { "worker.ts": 'export default "no contract yet";' });
		const { plugins, shows } = await readerComponent(a);
		await plugins.scripts("worker", context);
		await writeFile(join(dir, "worker.ts"), reader);
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value.dirty).toEqual(["reader"]));
		holdRead(join(await realpath(polls), "contract.ts"));
		try {
			const first = plugins.apply([noHosts], context);
			await reads.reached.promise;
			// Saved after the build read the contract, before it said what it read: the next apply's verify reads it, the
			// first apply's record naming it.
			await writeFile(join(polls, "contract.ts"), titled("VALUE_SECOND"));
			await settleFileEvents();
			const next = plugins.apply([noHosts], context);
			reads.resume.resolve();
			await Promise.all([first, next]);
		} finally {
			reads.resume.resolve();
		}
		expect(shows()).toBe("VALUE_SECOND");
		expect(plugins.state.value.dirty).toEqual([]);
		plugins.close();
	});
});

describe("builds that overlap, discoveries during builds, replaced directories (ERNDL-1292 round 2, D122)", () => {
	it("marks a first-use build that copied a file of a plugin a discovery during it removed", async () => {
		const a = await tempRoot();
		const polls = await writePlugin(a, "polls", {
			"contract.ts": titled("VALUE_OLD"),
			"server.ts": "export default 1;",
		});
		const dir = await writePlugin(a, "reader", { "worker.ts": reader });
		const { plugins, shows } = await readerComponent(a);
		holdRead(join(await realpath(dir), "worker.ts"));
		try {
			const loading = plugins.scripts("worker", context);
			await reads.reached.promise;
			// The plugin goes, its contract file stays (a file of the root): no file the reader read changes.
			await rm(join(polls, "server.ts"));
			await settleFileEvents();
			await waitFor(() => expect(plugins.state.value.set).toBe(true));
			const applying = plugins.apply([noHosts], context);
			await waitFor(() => expect(plugins.discovery.plugins.map(({ name }) => name)).not.toContain("polls"));
			reads.resume.resolve();
			await Promise.all([loading, applying]);
		} finally {
			reads.resume.resolve();
		}
		// Built against the discovery that still had polls: its copy is of a plugin the app no longer has, so it builds
		// again, now copying the root's file.
		expect(shows()).toBe("VALUE_OLD");
		expect(plugins.state.value.dirty).toEqual(["reader"]);
		await plugins.apply([noHosts], context);
		expect(shows()).toBe("VALUE_OLD");
		expect(plugins.state.value.dirty).toEqual([]);
		plugins.close();
	});

	it("never lets a late first-use build replace the record of a newer build of the same facet", async () => {
		const a = await tempRoot();
		const old = await writePlugin(a, "old", { "contract.ts": titled("VALUE_OLD") });
		const fresh = await writePlugin(a, "new", { "contract.ts": titled("VALUE_NEW") });
		const dir = await writePlugin(a, "reader", { "worker.ts": readerOf("old") });
		const { plugins, shows } = await readerComponent(a);
		const newContract = join(await realpath(fresh), "contract.ts");
		const registered = Promise.withResolvers<void>();
		const real = PluginWatcher.prototype.built;
		const spy = vi.spyOn(PluginWatcher.prototype, "built").mockImplementation(async function (
			this: PluginWatcher,
			plugin,
			built,
			start,
			context,
		) {
			const outcome = await real.call(this, plugin, built, start, context);
			if (built.kind === "script" && built.copied.includes(newContract)) registered.resolve();
			return outcome;
		});
		holdRead(join(await realpath(old), "contract.ts"));
		try {
			const loading = plugins.scripts("worker", context);
			await reads.reached.promise;
			await writeFile(join(dir, "worker.ts"), readerOf("new"));
			await settleFileEvents();
			// The kind's first set is not made yet, so nothing of it runs and nothing is dirty: the reader is built by name.
			const rolled = plugins.build(["reader"], context).then((built) => plugins.rollout([noHosts], built, context));
			await registered.promise;
			reads.resume.resolve();
			await Promise.all([rolled, loading]);
		} finally {
			reads.resume.resolve();
			spy.mockRestore();
		}
		expect(shows()).toBe("VALUE_NEW");
		expect(plugins.state.value.dirty).toEqual([]);
		await writeFile(join(fresh, "contract.ts"), titled("VALUE_NEWER"));
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value.dirty).toEqual(["reader"]));
		await plugins.apply([noHosts], context);
		expect(shows()).toBe("VALUE_NEWER");
		plugins.close();
	});

	it("never lets a late build of a plugin discovery forgot record what it read", async () => {
		const a = await tempRoot();
		const polls = await writePlugin(a, "polls", { "contract.ts": titled("VALUE_OLD") });
		const dir = await writePlugin(a, "reader", { "worker.ts": reader });
		const { plugins } = await readerComponent(a);
		holdRead(join(await realpath(polls), "contract.ts"));
		try {
			const loading = plugins.scripts("worker", context);
			await reads.reached.promise;
			await rm(join(dir, "worker.ts"));
			await settleFileEvents();
			await waitFor(() => expect(plugins.state.value.set).toBe(true));
			const applying = plugins.apply([noHosts], context);
			await waitFor(() => expect(plugins.discovery.plugins.map(({ name }) => name)).not.toContain("reader"));
			reads.resume.resolve();
			await Promise.all([loading, applying]);
		} finally {
			reads.resume.resolve();
		}
		expect(plugins.current("worker")).toEqual([]);
		await writeFile(join(polls, "contract.ts"), titled("VALUE_NEW"));
		await settleFileEvents();
		await plugins.changedBase(context);
		expect(plugins.state.value.dirty).toEqual([]);
		await plugins.apply([noHosts], context);
		expect(plugins.state.value.dirty).toEqual([]);
		plugins.close();
	});

	it("gives a new reader's failed first build a retry mark: the file it lacked appears, the next apply builds it", async () => {
		const a = await tempRoot();
		const { plugins, shows } = await readerComponent(a);
		await plugins.scripts("worker", context);
		await writePlugin(a, "reader", { "worker.ts": reader });
		await waitFor(() => expect(plugins.state.value.set).toBe(true));
		await settleFileEvents();
		await plugins.apply([noHosts], context);
		expect(shows()).toMatch(/^worker\.ts:1:23: Could not resolve "\.\.\/polls\/contract\.ts"/);
		expect(plugins.state.value.dirty).toEqual(["reader"]);
		await writePlugin(a, "polls", { "contract.ts": titled("VALUE_PLUGIN") });
		await waitFor(() => expect(plugins.state.value.set).toBe(true));
		await settleFileEvents();
		await plugins.apply([noHosts], context);
		expect(shows()).toBe("VALUE_PLUGIN");
		expect(plugins.state.value.dirty).toEqual([]);
		plugins.close();
	});

	it("never lets apply ship its build of a facet a worker's first use built anew meanwhile, nor leave it clean", async () => {
		const a = await tempRoot();
		const polls = await writePlugin(a, "polls", { "contract.ts": titled("VALUE_SECOND"), "other.ts": titled("A") });
		await writePlugin(a, "reader", {
			"worker.ts": reader,
			"server.ts": readerOf("polls").replace("contract", "other"),
		});
		const { plugins, shows } = await readerComponent(a);
		const steps: readonly RolloutStep[] = [noHosts, { ...noHosts, name: "servers", kinds: ["server"] }];
		// The server started; no worker yet, so no worker facet was built. An edit of what its server facet read makes
		// the reader dirty.
		await plugins.scripts("server", context);
		await writeFile(join(polls, "other.ts"), titled("B"));
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value.dirty).toContain("reader"));
		holdRead(join(await realpath(polls), "contract.ts"));
		try {
			// The apply builds both facets of the reader; its worker facet's read of the contract (the only one) is held.
			const applying = plugins.apply(steps, context);
			await reads.reached.promise;
			await writeFile(join(polls, "contract.ts"), titled("VALUE_THIRD"));
			await settleFileEvents();
			// The first worker: its build of the reader is newer than the apply's.
			await plugins.scripts("worker", context);
			expect(shows()).toBe("VALUE_THIRD");
			reads.resume.resolve();
			await applying;
		} finally {
			reads.resume.resolve();
		}
		expect(shows()).toBe("VALUE_THIRD");
		expect(plugins.state.value.dirty).toContain("reader");
		await settleFileEvents();
		await plugins.apply(steps, context);
		expect(shows()).toBe("VALUE_THIRD");
		expect(plugins.state.value.dirty).toEqual([]);
		plugins.close();
	});

	it("ships a plugin's facet a newer build left alone and leaves out the one it replaced, keeping the plugin dirty", async () => {
		const b = await tempRoot();
		const dir = await writePlugin(b, "reader", {
			"server.ts": 'export default "VALUE_FIRST";',
			"worker.ts": 'export default "VALUE_OLD";',
		});
		const { plugins } = await component(b);
		const { steps, shipped } = recordingSteps();
		await plugins.scripts("server", context);
		await writeFile(join(dir, "server.ts"), 'export default "VALUE_NEW_SERVER";');
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value.dirty).toContain("reader"));
		holdRead(join(await realpath(dir), "worker.ts"));
		try {
			const applying = plugins.apply(steps, context);
			await reads.reached.promise;
			await writeFile(join(dir, "worker.ts"), 'export default "VALUE_NEW_WORKER";');
			// The first worker: its build of the reader's worker facet is newer than the apply's.
			await plugins.scripts("worker", context);
			reads.resume.resolve();
			await applying;
		} finally {
			reads.resume.resolve();
		}
		expect(shipped).toEqual([["server"], ["server"]]);
		expect([showsOf(plugins, "server"), showsOf(plugins, "worker")]).toEqual([
			"VALUE_NEW_SERVER",
			"VALUE_NEW_WORKER",
		]);
		expect(plugins.state.value.dirty).toEqual(["reader"]);
		// macOS FSEvents may deliver the worker's edit again, later: during the apply it would keep the mark.
		await settleFileEvents();
		await plugins.apply(steps, context);
		expect(plugins.state.value.dirty).toEqual([]);
		plugins.close();
	});

	it("gives a newly discovered plugin whose every facet a newer, unshipped build replaced a retry mark", async () => {
		const a = await tempRoot();
		const stage = await tempRoot();
		const dir = await writePlugin(stage, "reader", {
			"server.ts": 'export default "VALUE_SERVER";',
			"worker.ts": 'export default "VALUE_WORKER";',
		});
		const { plugins } = await component(a);
		const { steps, shipped } = recordingSteps();
		// Both sets exist: a new plugin's scripts reach them only through a rollout.
		await plugins.scripts("server", context);
		await plugins.scripts("worker", context);
		await rename(dir, join(a, "reader"));
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value.set).toBe(true));
		expect(plugins.state.value.dirty).toEqual([]);
		holdRead(join(await realpath(a), "reader", "worker.ts"));
		try {
			const applying = plugins.apply(steps, context);
			await reads.reached.promise;
			// A newer build of both facets, never rolled out.
			const newer = await plugins.build(["reader"], context);
			expect(newer.facets.map(({ kind }) => kind)).toEqual(["script", "script"]);
			reads.resume.resolve();
			await applying;
		} finally {
			reads.resume.resolve();
		}
		expect(shipped).toEqual([[], []]);
		expect(plugins.state.value.dirty).toEqual(["reader"]);
		await plugins.apply(steps, context);
		expect([showsOf(plugins, "server"), showsOf(plugins, "worker")]).toEqual(["VALUE_SERVER", "VALUE_WORKER"]);
		expect(plugins.state.value.dirty).toEqual([]);
		plugins.close();
	});

	it("gives that retry mark also when a step stops the rollout after the facets were left out", async () => {
		const a = await tempRoot();
		const stage = await tempRoot();
		const dir = await writePlugin(stage, "reader", {
			"server.ts": 'export default "VALUE_SERVER";',
			"worker.ts": 'export default "VALUE_WORKER";',
		});
		const { plugins } = await component(a);
		const { steps, shipped } = recordingSteps();
		// Both sets exist: a new plugin's scripts reach them only through a rollout.
		await plugins.scripts("server", context);
		await plugins.scripts("worker", context);
		await rename(dir, join(a, "reader"));
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value.set).toBe(true));
		expect(plugins.state.value.dirty).toEqual([]);
		holdRead(join(await realpath(a), "reader", "worker.ts"));
		try {
			const stopping: RolloutStep = {
				...steps[1]!,
				reload: async (built, ctx) => {
					await steps[1]!.reload(built, ctx);
					throw new Error("worker step unavailable");
				},
			};
			const applying = plugins.apply([steps[0]!, stopping], context);
			await reads.reached.promise;
			// A newer build of both facets, never rolled out.
			const newer = await plugins.build(["reader"], context);
			expect(newer.facets.map(({ kind }) => kind)).toEqual(["script", "script"]);
			reads.resume.resolve();
			expect((await applying).stopped?.step).toBe("worker");
		} finally {
			reads.resume.resolve();
		}
		expect(shipped).toEqual([[], []]);
		expect(plugins.state.value.dirty).toEqual(["reader"]);
		await plugins.apply(steps, context);
		expect([showsOf(plugins, "server"), showsOf(plugins, "worker")]).toEqual(["VALUE_SERVER", "VALUE_WORKER"]);
		expect(plugins.state.value.dirty).toEqual([]);
		plugins.close();
	});

	it("retires the records and builds of a facet whose file went, keeping its plugin's other facets'", async () => {
		const a = await tempRoot();
		const polls = await writePlugin(a, "polls", { "contract.ts": titled("VALUE_FIRST") });
		const dir = await writePlugin(a, "reader", {
			"server.ts": 'export default "unrelated";',
			"worker.ts": reader,
		});
		const { plugins } = await readerComponent(a);
		const steps: readonly RolloutStep[] = [noHosts, { ...noHosts, name: "servers", kinds: ["server"] }];
		holdRead(join(await realpath(polls), "contract.ts"));
		try {
			const loading = plugins.scripts("worker", context);
			await reads.reached.promise;
			await rm(join(dir, "worker.ts"));
			await settleFileEvents();
			await waitFor(() => expect(plugins.state.value.set).toBe(true));
			const applying = plugins.apply(steps, context);
			await waitFor(() =>
				expect(plugins.discovery.plugins.find(({ name }) => name === "reader")?.facets.worker).toBeUndefined(),
			);
			reads.resume.resolve();
			await Promise.all([loading, applying]);
		} finally {
			reads.resume.resolve();
		}
		expect(plugins.current("worker")).toEqual([]);
		expect(plugins.state.value.dirty).toEqual([]);
		// No discovered facet reads polls now: its next edit rebuilds nothing.
		await writeFile(join(polls, "contract.ts"), titled("VALUE_SECOND"));
		await settleFileEvents();
		await plugins.changedBase(context);
		expect(plugins.state.value.dirty).toEqual([]);
		const built = await plugins.build(plugins.state.value.dirty, context);
		expect(built.facets.map(({ plugin, facet }) => `${plugin}/${facet}`)).toEqual([]);
		plugins.close();
	});

	it("rebuilds the readers of a plugin directory replaced in place (moved aside, another moved in)", async () => {
		const a = await tempRoot();
		const stage = await tempRoot();
		const polls = await writePlugin(a, "polls", { "contract.ts": titled("VALUE_FIRST") });
		const next = await writePlugin(stage, "next", { "contract.ts": titled("VALUE_SECOND") });
		await writePlugin(a, "reader", { "worker.ts": reader });
		const { plugins, shows } = await readerComponent(a);
		await plugins.scripts("worker", context);
		expect(shows()).toBe("VALUE_FIRST");
		// Windows refuses to rename a directory while a scan has it or a file in it open (files/README.md): a retry
		// succeeds, as for any tool.
		await waitFor(() => rename(polls, join(stage, "old")));
		await waitFor(() => rename(next, polls));
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value.dirty).toContain("reader"));
		await plugins.apply([noHosts], context);
		expect(shows()).toBe("VALUE_SECOND");
		expect(plugins.state.value.dirty).toEqual([]);
		plugins.close();
	});
});

describe("GC", () => {
	it("collects old facets over 200 reloads; the heap stays flat after warm-up", async () => {
		const root = await tempRoot();
		const made: WeakRef<object>[] = [];
		const probe = { made: (closure: object) => void made.push(new WeakRef(closure)) };
		const source = (label: string) =>
			[
				'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
				'import { made } from "@test/probe";',
				'const Item = local("test.gc", { version: 1, params: {}, members: { label: str() } });',
				// A closure per evaluation, which only this evaluation's code holds.
				`const state = { label: ${JSON.stringify(label)}, big: new Array(10_000).fill(${JSON.stringify(label)}) };`,
				"made(state);",
				"export default defineFacet((host) => host.serve(Item, () => ({ label: constant(state.label) })));",
			].join("\n");
		await writePlugin(root, "gc", { "worker.ts": source("a") });
		const modules = { ...HOST_PACKAGES, "@test/probe": probe };
		const plugins = createPlugins({ roots: [root], kinds: kindsOf(modules), onError: () => {} }, context);
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules }, context);
		const first = await plugins.build(["gc"], context);
		await writeFiles(join(root, "gc"), { "worker.ts": source("b") });
		const second = await plugins.build(["gc"], context);
		const reload = async (count: number) => {
			for (let i = 0; i < count; i++) await plugins.reload(host, i % 2 === 0 ? second : first, context);
		};
		await reload(20);
		const warm = await settledHeap();
		await reload(200);
		const after = await settledHeap();
		expect(after - warm).toBeLessThan(2 * 1024 * 1024);
		await expectCollected(...made.slice(0, made.length - 2));
		await host.close(context);
		plugins.close();
	});
});

describe("end to end: a server and a worker", () => {
	it("loads plugin directories, rolls an edit out (server, then worker), and keeps a broken edit old on both", async () => {
		type P = { readonly kind: "server" } | { readonly kind: "worker" };
		const root = await tempRoot(["contracts", "notes"]);
		const { plugins } = await component(root);
		const [up, down] = memoryLinkPair();
		const worker = createHost<P>({ address: Worker(), principal: { kind: "worker" }, onError: () => {} });
		worker.connect(up, { principal: { kind: "server" } }, context);
		const server = createHost<P>({ principal: { kind: "server" }, onError: () => {} });
		server.route(
			Worker,
			{ authorize: () => true, resolve: async () => ({ link: down, principal: { kind: "worker" } }) },
			context,
		);
		await plugins.load(worker, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
		await plugins.load(server, { kind: "server", core: [], modules: HOST_PACKAGES }, context);
		const notes = await server.get(Notes, {}, context);
		const index = await server.get(Index, {}, context);
		expect([notes.label.value, index.label.value]).toEqual(["v1", "v1"]);
		await notes.add(context);
		const frames = changesOf(await notes.label.watch(context));
		const steps = [plugins.step("server", server as Host<P>), plugins.step("worker", worker as Host<P>)];

		await writeFile(join(root, "notes", "label.ts"), 'export const label = "v2";\n');
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value).toMatchObject({ dirty: ["notes"] }));
		const rolled = await plugins.rollout(steps, await plugins.build(plugins.state.value.dirty, context), context);
		expect(
			rolled.steps.map(({ name, hosts }) => [name, reportOf(hosts).plugins.changed, reportOf(hosts).objects]),
		).toEqual([
			["server", ["notes"], [{ object: "test.index", kind: "restarted" }]],
			["worker", ["notes"], [{ object: "test.notes", kind: "restarted" }]],
		]);
		await transported();
		await delivered();
		expect(valuesOf(frames)).toEqual(["v2"]);
		expect([notes.label.value, notes.count.value, index.label.value]).toEqual(["v2", 1, "v2"]);
		expect(plugins.state.value).toMatchObject({ dirty: [] });

		await writeFile(join(root, "notes", "label.ts"), "export const label = ;\n");
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value).toMatchObject({ dirty: ["notes"] }));
		const broken = await plugins.rollout(steps, await plugins.build(plugins.state.value.dirty, context), context);
		expect(broken.steps.map(({ name, hosts }) => [name, failedNames(reportOf(hosts))])).toEqual([
			["server", ["notes"]],
			["worker", ["notes"]],
		]);
		await transported();
		expect([notes.label.value, index.label.value, notes.state.value]).toEqual(["v2", "v2", { kind: "live" }]);
		expect(plugins.state.value).toMatchObject({ dirty: ["notes"] });
		await server.close(context);
		await worker.close(context);
		plugins.close();
	});
});

describe("fix round 1", () => {
	it("serializes reloads of one host: two started together keep both changes (Astra, Sol, Opus S1)", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		await itemPlugin(root, "b", "b1");
		const { plugins } = await component(root);
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
		await itemPlugin(root, "a", "a2");
		const builtA = await plugins.build(["a"], context);
		await itemPlugin(root, "b", "b2");
		const builtB = await plugins.build(["b"], context);
		const reports = await Promise.all([plugins.reload(host, builtA, context), plugins.reload(host, builtB, context)]);
		expect(reports.map(({ plugins: { changed } }) => changed)).toEqual([["a"], ["b"]]);
		const label = async (dir: string) =>
			(await host.get(local(`test.${dir}`, { version: 1, params: {}, members: { label: str() } }), {}, context))
				.label.value;
		expect([await label("a"), await label("b")]).toEqual(["a2", "b2"]);
		await host.close(context);
		plugins.close();
	});

	it("applies the removals of the build it was given, never a later discovery's (Astra)", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		await itemPlugin(root, "b", "b1");
		const { plugins } = await component(root);
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
		await itemPlugin(root, "a", "a2");
		const first = await plugins.build(["a"], context);
		await rm(join(root, "b"), { recursive: true });
		await settleFileEvents();
		await waitFor(() => expect(plugins.state.value).toMatchObject({ set: true }));
		const later = await plugins.build([], context);
		expect([first.removed, later.removed]).toEqual([[], ["b"]]);
		const report = await plugins.reload(host, first, context);
		expect(report.plugins).toEqual({ added: [], changed: ["a"], removed: [] });
		expect((await plugins.reload(host, later, context)).plugins.removed).toEqual(["b"]);
		await host.close(context);
		plugins.close();
	});

	it("adopts what a reload committed when its wait aborts after the commit: a later reload keeps it (Astra)", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		await itemPlugin(root, "b", "b1");
		const { plugins } = await component(root);
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
		const Item = local("test.a", { version: 1, params: {}, members: { label: str() } });
		const item = await host.get(Item, {}, context);
		await itemPlugin(root, "a", "a2");
		const first = await plugins.build(["a"], context);
		// The abort lands right after the reload's commit (its publication batch), while it waits for its report.
		const { batch } = host as ChordHost;
		const commit = batch.commit.bind(batch);
		const controller = new AbortController();
		const aborting = withAbortSignal(controller.signal, context);
		const hook = vi.spyOn(batch, "commit").mockImplementation((adopt, ctx) => {
			commit(adopt, ctx);
			if (ctx === aborting) controller.abort();
		});
		expect(await rejection(plugins.reload(host, first, aborting))).toMatchObject({
			code: "aborted",
			details: { committed: { added: [], changed: ["a"], removed: [], failed: [] } },
		});
		hook.mockRestore();
		// Restarted: the new attempt goes live once the old one ended.
		await flushed();
		expect(item.label.value).toBe("a2");
		await itemPlugin(root, "b", "b2");
		await plugins.reload(host, await plugins.build(["b"], context), context);
		await flushed();
		expect(item.label.value).toBe("a2");
		await host.close(context);
		plugins.close();
	});

	it("leaves a plugin out of a host whose kind its rebuilt facets no longer have (Opus recheck R1)", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const { plugins } = await component(root);
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
		// The plugin keeps a server facet only.
		await rm(join(root, "a", "worker.ts"));
		await writeFiles(join(root, "a"), {
			"server.ts": 'import { defineFacet } from "@earendil-works/chord";\nexport default defineFacet(() => {});',
		});
		await waitFor(() => expect(plugins.state.value).toMatchObject({ set: true }));
		const built = await plugins.build(["a"], context);
		expect(built.removed).toEqual([]);
		expect((await plugins.reload(host, built, context)).plugins).toEqual({
			added: [],
			changed: [],
			removed: ["a"],
		});
		await host.close(context);
		plugins.close();
	});

	it("reloads a structured clone of a build as the build itself: it is plain data (Astra)", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const { plugins } = await component(root);
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules: HOST_PACKAGES }, context);
		const item = await host.get(local("test.a", { version: 1, params: {}, members: { label: str() } }), {}, context);
		await itemPlugin(root, "a", "a2");
		await waitFor(() => expect(plugins.state.value).toMatchObject({ dirty: ["a"] }));
		const built = await plugins.build(["a"], context);
		expect((await plugins.reload(host, structuredClone(built), context)).plugins.changed).toEqual(["a"]);
		await flushed();
		expect(item.label.value).toBe("a2");
		// The marks clear only through the build object itself (a copy carries no snapshot).
		const result = await plugins.rollout([plugins.step("worker", host)], structuredClone(built), context);
		expect(result.stopped).toBeUndefined();
		expect(plugins.state.value).toMatchObject({ dirty: ["a"] });
		await host.close(context);
		plugins.close();
	});

	it("reads a changed package.json again at the next build: a new dependency is accepted (Astra, Sol)", async () => {
		const root = await tempRoot();
		const tools = await tempRoot();
		await writeFiles(tools, { "npm.mjs": "process.exit(0);" });
		const dir = await writePlugin(root, "a", {
			"worker.ts": 'import { label } from "./helper.ts";\nexport default { setup: () => {}, label };',
			"helper.ts": 'export const label = "old";',
		});
		await settleFileEvents();
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: kindsOf(HOST_PACKAGES),
				install: { npmCommand: [process.execPath, join(tools, "npm.mjs")] },
				onError: () => {},
			},
			context,
		);
		await settleFileEvents();
		expect((await plugins.build([], context)).facets.map(({ kind }) => kind)).toEqual(["script"]);
		await writeFiles(dir, {
			"package.json": JSON.stringify({ type: "module", dependencies: { "new-dep": "1.0.0" } }),
		});
		await waitFor(() => expect(plugins.state.value).toMatchObject({ install: ["a"] }));
		await writePackage(dir, "new-dep", { "index.js": 'exports.label = "new";' });
		await writeFiles(dir, { "helper.ts": 'export { label } from "new-dep";' });
		await plugins.installDependencies("a", context);
		expect(plugins.state.value).toMatchObject({ set: false });
		const built = await plugins.build(["a"], context);
		expect(built.facets).toEqual([expect.objectContaining({ kind: "script", plugin: "a" })]);
		expect(plugins.discovery.plugins[0]!.package?.dependencies).toEqual(["new-dep"]);
		plugins.close();
	});
});

describe("the reload queues and garbage collection", () => {
	it("lets a rejected new facet go once its report is dropped, the kept old one live (Sol)", async () => {
		const root = await tempRoot();
		const made: WeakRef<object>[] = [];
		const probe = { made: (value: object) => made.push(new WeakRef(value)) };
		const source = (bad: boolean) =>
			[
				'import { constant, defineFacet, int, local } from "@earendil-works/chord";',
				'import { made } from "@test/probe";',
				`const state = { bad: ${bad}, big: new Array(10000).fill("payload") };`,
				"made(state);",
				'const Type = local("test.failed-gc", { version: 1, params: {}, members: { n: int() } });',
				"export default defineFacet((h) => {",
				'\tif (state.bad) throw new Error("bad setup");',
				"\th.serve(Type, () => ({ n: constant(state.big.length) }));",
				"});",
			].join("\n");
		const dir = await writePlugin(root, "failed", { "worker.ts": source(false) });
		const modules = { ...HOST_PACKAGES, "@test/probe": probe };
		const plugins = createPlugins({ roots: [root], kinds: kindsOf(modules), onError: () => {} }, context);
		const host = createHost({ onError: () => {} });
		await plugins.load(host, { kind: "worker", core: [], modules }, context);
		await writeFiles(dir, { "worker.ts": source(true) });
		const built = await plugins.build(["failed"], context);
		// The report (its failure's error holds the new facet's closure) is dropped here; the queues must not keep it.
		expect((await plugins.reload(host, built, context)).failed.map(({ plugin }) => plugin)).toEqual(["failed"]);
		await expectCollected(made[1]!);
		expect(made[0]!.deref()).toBeDefined();
		await host.close(context);
		plugins.close();
	});
});

describe("what runs and what is dirty, compared with disk (ERNDL-1781 round 1)", () => {
	const A = 'export default "VALUE_A";';
	const B = 'export default "VALUE_B";';
	/** A step of `kind` with no hosts (`name` defaults to the kind). */
	const step = (kind: string, name = kind): RolloutStep => ({
		name,
		kinds: [kind],
		reload: async () => ({ hosts: [] }),
	});
	/** A step of `kind` that rejects: the rollout stops there. */
	const stopping = (kind: string, name = kind): RolloutStep => ({
		name,
		kinds: [kind],
		reload: async () => {
			throw new Error("test: the step stopped");
		},
	});

	/**
	 * The component over a root holding `files` (`options.base`: base code), with synchronous edits of the root (`write`,
	 * `drop`, `link`), the marks after a verify (`marks`), and the `VALUE_*` each plugin's current script of a kind shows.
	 */
	async function probed(files: Readonly<Record<string, string>>, options: { readonly base?: readonly string[] } = {}) {
		const root = await realpath(await tempRoot());
		await writeFiles(root, files);
		await settleFileEvents();
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: kindsOf(HOST_PACKAGES),
				install: { npmCommand: [process.execPath, "-e", "process.exit(0)", "--"] },
				onError: () => {},
				...options,
			},
			context,
		);
		const at = (path: string) => join(root, ...path.split("/"));
		const write = (path: string, text: string) => {
			mkdirSync(dirname(at(path)), { recursive: true });
			writeFileSync(at(path), text);
		};
		const drop = (path: string) => rmSync(at(path), { recursive: true });
		const link = (path: string, target: string) => {
			rmSync(at(path), { force: true });
			symlinkSync(target, at(path), "file");
		};
		const marks = async () => {
			await plugins.changedBase(context);
			return plugins.state.value;
		};
		const shows = (kind = "worker") =>
			Object.fromEntries(
				(plugins.current(kind) ?? []).map(({ plugin, built }) => [
					plugin.name,
					built.kind === "script" ? /"(VALUE_\w+)"/.exec(built.source)?.[1] : "failed",
				]),
			);
		return { root, plugins, at, write, drop, link, marks, shows };
	}

	it("keeps a plugin dirty after a rollout that stopped once a step shipped its build, a revert to what ran before too (B-1)", async () => {
		const { plugins, write, marks, shows } = await probed({ "a/worker.ts": A });
		await plugins.scripts("worker", context);
		write("a/worker.ts", B);
		const result = await plugins.apply([step("worker"), stopping("worker", "again")], context);
		expect(result.stopped?.step).toBe("again");
		expect(shows()).toEqual({ a: "VALUE_B" });
		write("a/worker.ts", A);
		expect((await marks()).dirty).toEqual(["a"]);
		plugins.close();
	});

	it("keeps a plugin dirty after a copy of its build was rolled out: what runs of it is not known (B-1)", async () => {
		const { plugins, write, marks, shows } = await probed({ "a/worker.ts": A });
		await plugins.scripts("worker", context);
		write("a/worker.ts", B);
		const built = await plugins.build(["a"], context);
		await plugins.rollout([step("worker")], structuredClone(built), context);
		expect(shows()).toEqual({ a: "VALUE_B" });
		write("a/worker.ts", A);
		expect((await marks()).dirty).toEqual(["a"]);
		plugins.close();
	});

	it("lists a removed plugin as dirty while a kind's set still holds it, and ships its removal at the next apply (B-2)", async () => {
		const { plugins, drop, marks, shows } = await probed({ "a/server.ts": A, "a/worker.ts": A });
		await plugins.scripts("worker", context);
		await plugins.scripts("server", context);
		drop("a");
		expect((await plugins.apply([stopping("server"), step("worker")], context)).stopped?.step).toBe("server");
		expect((await marks()).dirty).toEqual(["a"]);
		await plugins.apply([step("server"), step("worker")], context);
		expect([shows("server"), shows("worker")]).toEqual([{}, {}]);
		expect((await marks()).dirty).toEqual([]);
		plugins.close();
	});

	it("ships the removal of a plugin an install's discovery found gone at the next apply (B-2)", async () => {
		const { plugins, drop, shows } = await probed({ "a/worker.ts": A, "b/worker.ts": A, "b/package.json": "{}" });
		await plugins.scripts("worker", context);
		drop("a");
		await plugins.installDependencies("b", context);
		await plugins.apply([step("worker")], context);
		expect(shows()).toEqual({ b: "VALUE_A" });
		plugins.close();
	});

	it("keeps another kind's install rebuild and failed build through a kind's first set (B-3)", async () => {
		const installed = await probed({ "a/package.json": "{}", "a/server.ts": A, "a/worker.ts": A });
		await installed.plugins.scripts("server", context);
		await installed.plugins.installDependencies("a", context);
		expect((await installed.marks()).dirty).toEqual(["a"]);
		await installed.plugins.scripts("worker", context);
		expect((await installed.marks()).dirty).toEqual(["a"]);
		installed.plugins.close();
		const failing = await probed({ "a/server.ts": "this is not valid", "a/worker.ts": A });
		await failing.plugins.scripts("server", context);
		expect((await failing.marks()).dirty).toEqual(["a"]);
		await failing.plugins.scripts("worker", context);
		expect((await failing.marks()).dirty).toEqual(["a"]);
		failing.plugins.close();
	});

	it("latches a reader whose build copied a file of a plugin directory gone before it first runs (B-4)", async () => {
		const { plugins, drop, marks, shows } = await probed({
			"polls/server.ts": A,
			"polls/sub/contract.ts": B,
			"reader/worker.ts": 'export { default } from "../polls/sub/contract.ts";',
		});
		await plugins.scripts("server", context);
		expect((await plugins.build(["reader"], context)).facets[0]?.kind).toBe("script");
		drop("polls/server.ts");
		const removal = await plugins.build([], context);
		expect(removal.removed).toEqual(["polls"]);
		// The worker's first set takes the reader's build made before polls went.
		await plugins.rollout([step("server"), step("worker")], removal, context);
		expect(shows()).toEqual({ reader: "VALUE_B" });
		expect((await marks()).dirty).toEqual(["reader"]);
		plugins.close();
	});

	it("latches a reader whose build bundled a package from a top installed before it runs (B-4)", async () => {
		const { plugins, write, marks, shows } = await probed({
			"producer/package.json": JSON.stringify({ dependencies: { lib: "1" } }),
			"producer/node_modules/lib/index.js": A,
			"producer/node_modules/lib/package.json": JSON.stringify({ name: "lib", main: "index.js" }),
			"producer/worker.ts": A,
			"producer/contract.ts": 'export { default } from "lib";',
			"reader/worker.ts": A,
		});
		await plugins.scripts("worker", context);
		write("reader/worker.ts", 'export { default } from "../producer/contract.ts";');
		const installing: RolloutStep = {
			...step("worker"),
			reload: async (built) => {
				expect(built.facets.map((facet) => (facet.kind === "script" ? facet.tops.length : -1))).toEqual([1]);
				write("producer/node_modules/lib/index.js", B);
				await plugins.installDependencies("producer", context);
				return { hosts: [] };
			},
		};
		await plugins.apply([installing], context);
		expect(shows().reader).toBe("VALUE_A");
		expect((await marks()).dirty).toEqual(["producer", "reader"]);
		plugins.close();
	});

	it("builds again for a facet file that is a link retargeted (B-5)", async () => {
		const { plugins, link, shows } = await probed({ "a/one.ts": A, "a/two.ts": B });
		link("a/worker.ts", "one.ts");
		await plugins.scripts("worker", context);
		expect(shows()).toEqual({ a: "VALUE_A" });
		link("a/worker.ts", "two.ts");
		await plugins.apply([step("worker")], context);
		expect(shows()).toEqual({ a: "VALUE_B" });
		plugins.close();
	});

	it("never blesses a resolution changed during a build and undone before its rollout: a link, a directory listing (B-5)", async () => {
		await deaf(async () => {
			const linked = await probed({
				"reader/worker.ts": 'export { default } from "../shared/foo.ts";',
				"shared/a.ts": A,
				"shared/b.ts": B,
			});
			linked.link("shared/foo.ts", "a.ts");
			await linked.plugins.scripts("worker", context);
			linked.link("shared/foo.ts", "b.ts");
			const built = await linked.plugins.build(["reader"], context);
			linked.link("shared/foo.ts", "a.ts");
			await linked.plugins.rollout([step("worker")], built, context);
			expect(linked.shows()).toEqual({ reader: "VALUE_B" });
			expect((await linked.marks()).dirty).toEqual(["reader"]);
			linked.plugins.close();
			const indexed = await probed({
				"reader/worker.ts": 'export { default } from "../shared/foo";',
				"shared/foo/index.ts": B,
				"shared/foo.ts": A,
			});
			await indexed.plugins.scripts("worker", context);
			indexed.drop("shared/foo.ts");
			const index = await indexed.plugins.build(["reader"], context);
			indexed.write("shared/foo.ts", A);
			await indexed.plugins.rollout([step("worker")], index, context);
			expect(indexed.shows()).toEqual({ reader: "VALUE_B" });
			expect((await indexed.marks()).dirty).toEqual(["reader"]);
			indexed.plugins.close();
		});
	});

	it("never blesses an index an apply's build took while a file beside it was gone, back before the rollout (B-5)", async () => {
		await deaf(async () => {
			const { plugins, write, drop, marks, shows } = await probed({
				"reader/worker.ts": 'export { default } from "../shared/foo";',
				"shared/foo/index.ts": B,
				"shared/foo.ts": A,
			});
			await plugins.scripts("worker", context);
			write("reader/worker.ts", 'export { default } from "../shared/foo"; // edited');
			const building = PluginWatcher.prototype.building;
			const spy = vi.spyOn(PluginWatcher.prototype, "building").mockImplementation(async function (
				this: PluginWatcher,
				plugin,
				ctx,
			) {
				const start = await building.call(this, plugin, ctx);
				drop("shared/foo.ts");
				return start;
			});
			try {
				const restoring: RolloutStep = {
					...step("worker"),
					reload: async () => {
						write("shared/foo.ts", A);
						return { hosts: [] };
					},
				};
				expect((await plugins.apply([restoring], context)).stopped).toBeUndefined();
			} finally {
				spy.mockRestore();
			}
			expect(shows()).toEqual({ reader: "VALUE_B" });
			expect((await marks()).dirty).toEqual(["reader"]);
			plugins.close();
		});
	});

	it("tracks the folder of a plugin discovered by a build: an asset added after its rollout marks it (B-6)", async () => {
		const { plugins, write, marks } = await probed({});
		await plugins.scripts("worker", context);
		write("a/worker.ts", A);
		await plugins.rollout([step("worker")], await plugins.build([], context), context);
		await marks();
		await plugins.build([], context);
		write("a/logo.png", "png");
		expect((await marks()).dirty).toEqual(["a"]);
		plugins.close();
	});

	it("keeps an install's rebuild when its caller stops waiting after npm succeeded (B-7)", async () => {
		const { plugins, marks } = await probed({ "a/worker.ts": A, "a/package.json": "{}" });
		await plugins.scripts("worker", context);
		const controller = new AbortController();
		const verify = PluginWatcher.prototype.verify;
		const spy = vi.spyOn(PluginWatcher.prototype, "verify").mockImplementation(function (this: PluginWatcher, ctx) {
			controller.abort(new Error("test: the caller left"));
			return verify.call(this, ctx);
		});
		try {
			await expect(plugins.installDependencies("a", withAbortSignal(controller.signal, context))).rejects.toThrow(
				"the caller left",
			);
		} finally {
			spy.mockRestore();
		}
		expect((await marks()).dirty).toEqual(["a"]);
		plugins.close();
	});

	it("asks for an install from discovery's bytes before any scan saw the edit (B-8)", async () => {
		await deaf(async () => {
			const { plugins, write } = await probed({ "a/worker.ts": A, "a/package.json": "{}" });
			await plugins.scripts("worker", context);
			write("a/package.json", JSON.stringify({ version: "1" }));
			await plugins.build([], context);
			expect(plugins.state.value.install).toEqual(["a"]);
			plugins.close();
		});
	});

	it("compares a package.json that is a link through its target: nothing to install at the start (B-8)", async () => {
		const { plugins, link, marks } = await probed({ "a/worker.ts": A, "a/meta.json": "{}" });
		link("a/package.json", "meta.json");
		await plugins.scripts("worker", context);
		expect((await marks()).install).toEqual([]);
		plugins.close();
	});

	it("counts the manifest an install read as installed, a same-size edit that kept its stamp too (B-8)", async () => {
		const { plugins, at, write } = await probed({ "a/worker.ts": A, "a/package.json": '{"v":0}' });
		const old = () => utimesSync(at("a/package.json"), 1000, 1000);
		old();
		await plugins.scripts("worker", context);
		write("a/package.json", '{"v":1}');
		old();
		await plugins.installDependencies("a", context);
		expect(plugins.state.value.install).toEqual([]);
		plugins.close();
	});

	it("raises set for each of two package.json files edited together, then reverted one at a time (B-9)", async () => {
		const { plugins, write, marks } = await probed({
			"a/worker.ts": A,
			"a/package.json": "{}",
			"b/worker.ts": A,
			"b/package.json": "{}",
		});
		await plugins.scripts("worker", context);
		write("a/package.json", '{"version":"1"}');
		write("b/package.json", '{"version":"1"}');
		expect((await marks()).set).toBe(true);
		await plugins.build([], context);
		expect((await marks()).set).toBe(false);
		write("a/package.json", "{}");
		expect((await marks()).set).toBe(true);
		await plugins.build([], context);
		expect((await marks()).set).toBe(false);
		write("b/package.json", "{}");
		expect((await marks()).set).toBe(true);
		plugins.close();
	});

	it("raises set for a plugin added in a repository linked into the root from outside it (B-9)", async () => {
		const outside = await realpath(await tempRoot());
		await writeFiles(outside, {
			"suite/package.json": JSON.stringify({ chord: { plugins: ["*"] } }),
			"suite/a/worker.ts": A,
		});
		const { plugins, at, marks, shows } = await probed({});
		symlinkSync(join(outside, "suite"), at("suite"), "dir");
		await plugins.scripts("worker", context);
		expect(Object.keys(shows())).toEqual(["suite/a"]);
		await writeFiles(join(outside, "suite"), { "b/worker.ts": B });
		expect((await marks()).set).toBe(true);
		plugins.close();
	});

	it("names no base change for a directory named like a source file (should)", async () => {
		const base = await realpath(await tempRoot());
		mkdirSync(join(base, "abc.ts"));
		const { plugins, marks } = await probed({}, { base: [base] });
		expect((await marks()).base).toEqual([]);
		plugins.close();
	});

	it("publishes nothing for a discovery that changes no mark, the first follower's value the baseline (should)", async () => {
		const { plugins } = await probed({ "a/worker.ts": A });
		await plugins.scripts("worker", context);
		const calls = changesOf(await plugins.state.watch(context));
		await delivered();
		const seen = calls.length;
		await plugins.build([], context);
		await delivered();
		expect(calls.length).toBe(seen);
		plugins.close();
	});

	it("keeps its marks at the close and lets go of every build start's layout (should)", async () => {
		const { plugins } = await probed({ "a/worker.ts": A });
		let layout: WeakRef<object> | undefined;
		const building = PluginWatcher.prototype.building;
		const spy = vi.spyOn(PluginWatcher.prototype, "building").mockImplementation(async function (
			this: PluginWatcher,
			plugin,
			ctx,
		) {
			const start = await building.call(this, plugin, ctx);
			layout = new WeakRef(start.layout);
			return start;
		});
		try {
			await plugins.scripts("worker", context);
		} finally {
			spy.mockRestore();
		}
		await plugins.build([], context);
		plugins.close();
		expect(plugins.state.value.dirty).toEqual([]);
		await expectCollected(layout!);
		expect(plugins.current("worker")).toHaveLength(1);
	});
});

describe("removals, readers, manifests and links compared with disk (ERNDL-1781 round 2)", () => {
	const A = 'export default "VALUE_A";';
	const B = 'export default "VALUE_B";';
	const step = (kind: string, name = kind): RolloutStep => ({
		name,
		kinds: [kind],
		reload: async () => ({ hosts: [] }),
	});

	/** As `probed` in round 1: the component over a root holding `files`, with synchronous edits and verified marks. */
	async function probed(files: Readonly<Record<string, string>>) {
		const root = await realpath(await tempRoot());
		await writeFiles(root, files);
		await settleFileEvents();
		const plugins = createPlugins(
			{
				roots: [root],
				kinds: kindsOf(HOST_PACKAGES),
				install: { npmCommand: [process.execPath, "-e", "process.exit(0)", "--"] },
				onError: () => {},
			},
			context,
		);
		const at = (path: string) => join(root, ...path.split("/"));
		const write = (path: string, text: string) => {
			mkdirSync(dirname(at(path)), { recursive: true });
			writeFileSync(at(path), text);
		};
		const drop = (path: string) => rmSync(at(path), { recursive: true });
		const link = (path: string, target: string) => {
			rmSync(at(path), { force: true });
			symlinkSync(target, at(path), "file");
		};
		const marks = async () => {
			await plugins.changedBase(context);
			return plugins.state.value;
		};
		const shows = (kind = "worker") =>
			Object.fromEntries(
				(plugins.current(kind) ?? []).map(({ plugin, built }) => [
					plugin.name,
					built.kind === "script" ? /"(VALUE_\w+)"/.exec(built.source)?.[1] : "failed",
				]),
			);
		return { root, plugins, at, write, drop, link, marks, shows };
	}

	it("keeps a removal its only kind's set dropped dirty when the step stops, names it removed until delivered, then forgets it", async () => {
		const { plugins, drop, marks } = await probed({ "a/worker.ts": A });
		await plugins.scripts("worker", context);
		const watcher = plugins.state as unknown as PluginWatcher;
		const tracked = watcher.tracked;
		drop("a");
		const stopping: RolloutStep = {
			...step("worker"),
			reload: async () => {
				throw new Error("test: the step stopped");
			},
		};
		expect((await plugins.apply([stopping], context)).stopped).toBeDefined();
		expect((await marks()).dirty).toEqual(["a"]);
		const next = await plugins.build([], context);
		expect(next.removed).toEqual(["a"]);
		await plugins.rollout([step("worker")], next, context);
		expect((await marks()).dirty).toEqual([]);
		expect(watcher.tracked).toBeLessThan(tracked);
		plugins.close();
	});

	it("keeps a removal a host failed to take dirty and named removed by the next build", async () => {
		const { plugins, drop, marks } = await probed({ "a/worker.ts": A });
		await plugins.scripts("worker", context);
		drop("a");
		const failing: RolloutStep = {
			...step("worker"),
			reload: async () => ({ hosts: [{ kind: "failed", host: "w1", error: new Error("test: delivery failed") }] }),
		};
		await plugins.apply([failing], context);
		expect((await marks()).dirty).toEqual(["a"]);
		expect((await plugins.build([], context)).removed).toEqual(["a"]);
		plugins.close();
	});

	it("builds a reader of a plugin directory an install's discovery found gone, though no one names it", async () => {
		const { plugins, drop, marks } = await probed({
			"polls/server.ts": A,
			"polls/sub/contract.ts": B,
			"reader/worker.ts": 'export { default } from "../polls/sub/contract.ts";',
			"other/worker.ts": A,
			"other/package.json": "{}",
		});
		await plugins.scripts("server", context);
		await plugins.scripts("worker", context);
		drop("polls/server.ts");
		await plugins.installDependencies("other", context);
		await marks();
		const next = await plugins.build([], context);
		expect(next.removed).toEqual(["polls"]);
		expect(next.facets.map(({ plugin }) => plugin)).toContain("reader");
		plugins.close();
	});

	it("takes a manifest's bytes from a scan after discovery: a revert clears, a change back during an install asks again", async () => {
		await deaf(async () => {
			const reverted = await probed({ "a/worker.ts": A, "a/package.json": "{}" });
			await reverted.plugins.scripts("worker", context);
			reverted.write("a/package.json", '{"version":"1"}');
			await reverted.plugins.build([], context);
			expect(reverted.plugins.state.value.install).toEqual(["a"]);
			reverted.write("a/package.json", "{}");
			expect((await reverted.marks()).install).toEqual([]);
			reverted.plugins.close();
		});
		const installing = await probed({ "a/worker.ts": A, "a/package.json": "{}" });
		await installing.plugins.scripts("worker", context);
		installing.write("a/package.json", '{"version":"1"}');
		const installed = PluginWatcher.prototype.installed;
		const spy = vi.spyOn(PluginWatcher.prototype, "installed").mockImplementation(function (
			this: PluginWatcher,
			...args
		) {
			installing.write("a/package.json", "{}");
			return installed.apply(this, args);
		});
		try {
			await installing.plugins.installDependencies("a", context);
		} finally {
			spy.mockRestore();
		}
		expect((await installing.marks()).install).toEqual(["a"]);
		installing.plugins.close();
	});

	it("follows a linked manifest: an edit of the file it names asks for an install, a retarget raises set", async () => {
		const { plugins, link, write, marks } = await probed({
			"a/worker.ts": A,
			"a/meta.json": "{}",
			"a/two.json": '{"version":"2"}',
		});
		link("a/package.json", "meta.json");
		await plugins.scripts("worker", context);
		write("a/meta.json", '{"version":"1"}');
		expect((await marks()).install).toEqual(["a"]);
		await plugins.build([], context);
		link("a/package.json", "two.json");
		await marks();
		expect((await marks()).set).toBe(true);
		plugins.close();
	});

	it("never blesses a link restored during the build though scans saw both of its switches", async () => {
		const { plugins, link, marks, shows } = await probed({
			"reader/worker.ts": 'export { default } from "../shared/foo.ts";',
			"shared/a.ts": A,
			"shared/b.ts": B,
		});
		link("shared/foo.ts", "a.ts");
		await plugins.scripts("worker", context);
		const building = PluginWatcher.prototype.building;
		const built = PluginWatcher.prototype.built;
		const starts = vi.spyOn(PluginWatcher.prototype, "building").mockImplementation(async function (
			this: PluginWatcher,
			plugin,
			ctx,
		) {
			const start = await building.call(this, plugin, ctx);
			link("shared/foo.ts", "b.ts");
			expect((await marks()).dirty).toEqual(["reader"]);
			return start;
		});
		const ends = vi.spyOn(PluginWatcher.prototype, "built").mockImplementation(async function (
			this: PluginWatcher,
			...args
		) {
			link("shared/foo.ts", "a.ts");
			expect((await marks()).dirty).toEqual([]);
			return built.apply(this, args);
		});
		try {
			await plugins.rollout([step("worker")], await plugins.build(["reader"], context), context);
		} finally {
			starts.mockRestore();
			ends.mockRestore();
		}
		expect(shows()).toEqual({ reader: "VALUE_B" });
		expect((await marks()).dirty).toEqual(["reader"]);
		plugins.close();
	});

	it("keeps a plugin linked into node_modules clean: nothing there is watched, so nothing of it is unseen", async () => {
		const outside = await realpath(await tempRoot());
		await writeFiles(outside, { "node_modules/a/worker.ts": A });
		const { plugins, at, marks } = await probed({});
		symlinkSync(join(outside, "node_modules", "a"), at("a"), "dir");
		await plugins.scripts("worker", context);
		expect(plugins.current("worker")?.[0]?.built.kind).toBe("script");
		await plugins.apply([step("worker")], context);
		expect((await marks()).dirty).toEqual([]);
		plugins.close();
	});

	it("forgets the install tops of removed plugins, and keeps no old discovery for a script that copied nothing", async () => {
		const { plugins, write, drop } = await probed({ "keep/worker.ts": A });
		await plugins.apply([step("worker")], context);
		const installs: Map<unknown, unknown>[] = [];
		const installed = PluginWatcher.prototype.installed;
		const spy = vi.spyOn(PluginWatcher.prototype, "installed").mockImplementation(function (
			this: PluginWatcher,
			top,
			...rest
		) {
			// The watcher's map of install tops: the one map `installed` sets the top in.
			const set = Map.prototype.set;
			Map.prototype.set = function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
				if (key === top && typeof value === "number") installs.push(this);
				return set.call(this, key, value);
			};
			try {
				return installed.call(this, top, ...rest);
			} finally {
				Map.prototype.set = set;
			}
		});
		try {
			for (let index = 0; index < 3; index++) {
				write(`p${index}/worker.ts`, A);
				write(`p${index}/package.json`, "{}");
				await plugins.apply([step("worker")], context);
				await plugins.installDependencies(`p${index}`, context);
				drop(`p${index}`);
				await plugins.apply([step("worker")], context);
			}
		} finally {
			spy.mockRestore();
		}
		expect(installs.length).toBe(3);
		expect(installs.every((map) => map.size === 0)).toBe(true);
		const old = new WeakRef(plugins.discovery);
		drop("keep");
		write("other/worker.ts", A);
		await plugins.apply([step("worker")], context);
		write("third/worker.ts", A);
		await plugins.apply([step("worker")], context);
		await expectCollected(old);
		plugins.close();
	});
});

describe("partial deliveries, late readers, unread manifests and chained links (ERNDL-1781 round 3)", () => {
	const A = 'export default "VALUE_A";';
	const B = 'export default "VALUE_B";';
	const step = (kind: string, name = kind): RolloutStep => ({
		name,
		kinds: [kind],
		reload: async () => ({ hosts: [] }),
	});
	/** A step of `kind` whose hosts answer as `hosts` gives. */
	const hosts = (kind: string, given: readonly RolloutHost[]): RolloutStep => ({
		...step(kind),
		reload: async () => ({ hosts: given }),
	});
	const failing: RolloutHost = { kind: "failed", host: "w1", error: new Error("test: delivery failed") };

	/** The component over a root holding `files`, as in rounds 1 and 2. */
	async function probed(files: Readonly<Record<string, string>>) {
		const root = await realpath(await tempRoot());
		await writeFiles(root, files);
		await settleFileEvents();
		const plugins = createPlugins({ roots: [root], kinds: kindsOf(HOST_PACKAGES), onError: () => {} }, context);
		const at = (path: string) => join(root, ...path.split("/"));
		const write = (path: string, text: string) => {
			mkdirSync(dirname(at(path)), { recursive: true });
			writeFileSync(at(path), text);
		};
		const link = (path: string, target: string, type: "file" | "dir" = "file") => {
			rmSync(at(path), { force: true });
			symlinkSync(target, at(path), type);
		};
		const marks = async () => {
			await plugins.changedBase(context);
			return plugins.state.value;
		};
		const shows = (kind = "worker") =>
			Object.fromEntries(
				(plugins.current(kind) ?? []).map(({ plugin, built }) => [
					plugin.name,
					built.kind === "script" ? /"(VALUE_\w+)"/.exec(built.source)?.[1] : "failed",
				]),
			);
		return { root, plugins, at, write, link, marks, shows };
	}

	it("keeps the removal of a plugin that never ran everywhere pending when its delivery fails", async () => {
		const { plugins, write, at, marks } = await probed({});
		await plugins.scripts("worker", context);
		write("a/worker.ts", A);
		const report: ReloadReport = { plugins: { added: ["a"], changed: [], removed: [] }, failed: [], objects: [] };
		const fine: RolloutHost = { kind: "reloaded", host: "w2", report };
		await plugins.apply([hosts("worker", [fine]), hosts("worker", [failing])], context);
		expect((await marks()).dirty).toEqual(["a"]);
		rmSync(at("a"), { recursive: true });
		await plugins.apply([hosts("worker", [failing, { kind: "stopped", host: "w2" }])], context);
		expect((await marks()).dirty).toEqual(["a"]);
		expect((await plugins.build([], context)).removed).toEqual(["a"]);
		plugins.close();
	});

	it("keeps nothing pending for a plugin no host ever took: its removal is no change once shipped", async () => {
		const { plugins, write, at, marks } = await probed({});
		await plugins.scripts("worker", context);
		write("a/worker.ts", A);
		await plugins.apply([hosts("worker", [failing])], context);
		expect((await marks()).dirty).toEqual(["a"]);
		rmSync(at("a"), { recursive: true });
		await plugins.apply([hosts("worker", [failing])], context);
		expect((await marks()).dirty).toEqual([]);
		expect((await plugins.build([], context)).removed).toEqual([]);
		plugins.close();
	});

	it("builds unnamed a reader first adopted after the plugin directory it copied from went", async () => {
		const { plugins, at, marks } = await probed({
			"polls/server.ts": A,
			"polls/sub/contract.ts": B,
			"reader/worker.ts": 'export { default } from "../polls/sub/contract.ts";',
		});
		await plugins.scripts("server", context);
		expect((await plugins.build(["reader"], context)).facets[0]?.kind).toBe("script");
		rmSync(at("polls/server.ts"));
		const removal = await plugins.build([], context);
		await plugins.rollout([step("server"), step("worker")], removal, context);
		expect((await marks()).dirty).toEqual(["reader"]);
		expect((await plugins.build([], context)).facets.map(({ plugin }) => plugin)).toEqual(["reader"]);
		plugins.close();
	});

	it("asks for an install from a manifest a save left with its old stamp, and from one a scan could not reach", async () => {
		const kept = await probed({ "a/package.json": '{"v":0}', "a/worker.ts": A });
		const old = () => utimesSync(kept.at("a/package.json"), 1000, 1000);
		old();
		await kept.plugins.scripts("worker", context);
		kept.write("a/package.json", '{"v":1}');
		old();
		await kept.plugins.build(["a"], context);
		expect(kept.plugins.state.value.install).toEqual(["a"]);
		kept.plugins.close();
		const unreached = await probed({ "a/package.json": '{"v":0}', "a/worker.ts": A });
		await unreached.plugins.scripts("worker", context);
		const folder = unreached.at("a");
		const list = ContentReads.prototype.list;
		const spy = vi.spyOn(ContentReads.prototype, "list").mockImplementation(function (this: ContentReads, path, ctx) {
			if (path === folder)
				return Promise.resolve({
					kind: "unknown",
					error: Object.assign(new Error("test: EMFILE"), { code: "EMFILE" }),
				});
			return list.call(this, path, ctx);
		});
		try {
			unreached.write("a/package.json", '{"v":1}');
			await unreached.plugins.build(["a"], context);
			expect(unreached.plugins.state.value.install).toEqual(["a"]);
		} finally {
			spy.mockRestore();
		}
		unreached.plugins.close();
	});

	it("follows a manifest through a linked directory: nothing to install at the start", async () => {
		const { plugins, link, marks } = await probed({ "a/worker.ts": A, "a/v1/meta.json": "{}" });
		link("a/current", "v1", "dir");
		link("a/package.json", "current/meta.json");
		await plugins.scripts("worker", context);
		expect(plugins.current("worker")?.[0]?.built.kind).toBe("script");
		expect((await marks()).install).toEqual([]);
		plugins.close();
	});

	it("builds again when the inner link of a chain a facet file or a relative import goes through is retargeted", async () => {
		for (const through of ["facet", "import"] as const) {
			const { plugins, link, shows } = await probed({
				"a/v1.ts": A,
				"a/v2.ts": B,
				...(through === "facet" ? {} : { "a/worker.ts": 'export { default } from "./first.ts";' }),
			});
			link("a/current.ts", "v1.ts");
			link(through === "facet" ? "a/worker.ts" : "a/first.ts", "current.ts");
			await plugins.scripts("worker", context);
			expect(shows()).toEqual({ a: "VALUE_A" });
			link("a/current.ts", "v2.ts");
			await plugins.apply([step("worker")], context);
			expect(shows()).toEqual({ a: "VALUE_B" });
			plugins.close();
		}
	});
});

describe("partial facets, stopped rollouts, failed first builds, linked manifests and implicit links (ERNDL-1781 round 4)", () => {
	const A = 'export default "VALUE_A";';
	const B = 'export default "VALUE_B";';
	const step = (kind: string, name = kind): RolloutStep => ({
		name,
		kinds: [kind],
		reload: async () => ({ hosts: [] }),
	});
	const hosts = (kind: string, given: readonly RolloutHost[]): RolloutStep => ({
		...step(kind),
		reload: async () => ({ hosts: given }),
	});
	const failing: RolloutHost = { kind: "failed", host: "w1", error: new Error("test: delivery failed") };
	const report: ReloadReport = { plugins: { added: [], changed: [], removed: [] }, failed: [], objects: [] };
	const fine: RolloutHost = { kind: "reloaded", host: "w2", report };

	/** The component over a root holding `files`, as in the rounds before. */
	async function probed(files: Readonly<Record<string, string>>) {
		const root = await realpath(await tempRoot());
		await writeFiles(root, files);
		await settleFileEvents();
		const plugins = createPlugins({ roots: [root], kinds: kindsOf(HOST_PACKAGES), onError: () => {} }, context);
		const at = (path: string) => join(root, ...path.split("/"));
		const write = (path: string, text: string) => {
			mkdirSync(dirname(at(path)), { recursive: true });
			writeFileSync(at(path), text);
		};
		const link = (path: string, target: string, type: "file" | "dir" = "file") => {
			mkdirSync(dirname(at(path)), { recursive: true });
			rmSync(at(path), { force: true });
			symlinkSync(target, at(path), type);
		};
		const marks = async () => {
			await plugins.changedBase(context);
			return plugins.state.value;
		};
		const shows = () =>
			Object.fromEntries(
				(plugins.current("worker") ?? []).map(({ plugin, built }) => [
					plugin.name,
					built.kind === "script" ? /"(VALUE_\w+)"/.exec(built.source)?.[1] : "failed",
				]),
			);
		return { root, plugins, at, write, link, marks, shows };
	}

	it("keeps the removal of one facet a host took pending while its delivery fails, the plugin still discovered", async () => {
		const { plugins, write, at, marks } = await probed({});
		await plugins.scripts("worker", context);
		await plugins.scripts("server", context);
		write("a/worker.ts", A);
		write("a/server.ts", A);
		await plugins.apply([step("server"), hosts("worker", [fine]), hosts("worker", [failing])], context);
		expect((await marks()).dirty).toEqual(["a"]);
		rmSync(at("a/worker.ts"));
		await plugins.apply([step("server"), hosts("worker", [failing, { kind: "stopped", host: "w2" }])], context);
		expect((await marks()).dirty).toEqual(["a"]);
		expect(Object.keys((await plugins.build(["a"], context)).plugins)).toEqual(["a"]);
		plugins.close();
	});

	it("keeps no facet no host took, though a later step stopped the rollout", async () => {
		const { plugins, write, at, marks } = await probed({});
		await plugins.scripts("worker", context);
		await plugins.scripts("server", context);
		write("a/worker.ts", A);
		const stopping: RolloutStep = {
			...step("server"),
			reload: async () => {
				throw new Error("test: the step stopped");
			},
		};
		expect((await plugins.apply([hosts("worker", [failing]), stopping], context)).stopped).toBeDefined();
		rmSync(at("a"), { recursive: true });
		await plugins.apply([step("server"), hosts("worker", [failing])], context);
		expect((await marks()).dirty).toEqual([]);
		expect((await plugins.build([], context)).removed).toEqual([]);
		plugins.close();
	});

	it("keeps no superseded facet a step never shipped, nor a failed first build that has no script", async () => {
		const superseded = await probed({});
		await superseded.plugins.scripts("worker", context);
		await superseded.plugins.scripts("server", context);
		superseded.write("a/worker.ts", A);
		let shipped = -1;
		await superseded.plugins.apply(
			[
				{
					...step("server"),
					reload: async () => {
						await superseded.plugins.build(["a"], context);
						return { hosts: [] };
					},
				},
				{
					...step("worker"),
					reload: async (built) => {
						shipped = built.facets.length;
						return { hosts: [fine] };
					},
				},
			],
			context,
		);
		expect(shipped).toBe(0);
		rmSync(superseded.at("a"), { recursive: true });
		await superseded.plugins.apply([hosts("worker", [failing])], context);
		expect((await superseded.marks()).dirty).toEqual([]);
		superseded.plugins.close();
		const broken = await probed({ "a/worker.ts": "this is not valid" });
		await broken.plugins.scripts("worker", context);
		expect(broken.shows()).toEqual({ a: "failed" });
		rmSync(broken.at("a"), { recursive: true });
		await broken.plugins.apply([hosts("worker", [failing])], context);
		expect((await broken.marks()).dirty).toEqual([]);
		broken.plugins.close();
	});

	it("keeps comparing a linked manifest a reread came to: a linked repository's, one retargeted before a build", async () => {
		const outside = await realpath(await tempRoot());
		await writeFiles(outside, { "repo/worker.ts": A, "repo/meta.json": "{}" });
		symlinkSync("meta.json", join(outside, "repo", "package.json"), "file");
		const linked = await probed({});
		symlinkSync(join(outside, "repo"), linked.at("a"), "dir");
		await linked.plugins.scripts("worker", context);
		expect(linked.plugins.current("worker")?.[0]?.built.kind).toBe("script");
		writeFileSync(join(outside, "repo", "meta.json"), '{"version":"1"}');
		await linked.marks();
		expect((await linked.marks()).install).toEqual(["a"]);
		linked.plugins.close();
		await deaf(async () => {
			const retargeted = await probed({ "a/worker.ts": A, "a/meta.json": "{}", "a/two.json": "{}" });
			retargeted.link("a/package.json", "meta.json");
			await retargeted.plugins.scripts("worker", context);
			retargeted.link("a/package.json", "two.json");
			await retargeted.plugins.build(["a"], context);
			await retargeted.marks();
			retargeted.write("a/two.json", '{"version":"1"}');
			await retargeted.marks();
			expect((await retargeted.marks()).install).toEqual(["a"]);
			retargeted.plugins.close();
		});
	});

	it("builds again when a link an import reached without naming it is retargeted: another extension, a directory's index", async () => {
		for (const [path, first, second] of [
			["a/chosen.ts", "first.js", "second.js"],
			["a/chosen/index.ts", "../first.js", "../second.js"],
		] as const) {
			const { plugins, link, shows } = await probed({
				"a/worker.ts": 'export { default } from "./chosen";',
				"a/first.js": A,
				"a/second.js": B,
			});
			link(path, first);
			await plugins.scripts("worker", context);
			expect(shows()).toEqual({ a: "VALUE_A" });
			link(path, second);
			await plugins.apply([step("worker")], context);
			expect(shows()).toEqual({ a: "VALUE_B" });
			plugins.close();
		}
	});

	it("reads each host's failures once, whatever the plugins shipped", async () => {
		const { plugins, write } = await probed({});
		await plugins.scripts("worker", context);
		let reads = 0;
		const failures = Array.from({ length: 20 }, (_, index) => {
			write(`p${index}/worker.ts`, A);
			return {
				get plugin() {
					reads++;
					return `p${index}`;
				},
				error: new Error("test: failed"),
			};
		});
		const failingAll: RolloutHost = { kind: "reloaded", host: "w1", report: { ...report, failed: failures } };
		await plugins.apply([hosts("worker", [failingAll])], context);
		expect(reads).toBeLessThanOrEqual(2 * failures.length);
		plugins.close();
	});
});

describe("links esbuild selected, and failed builds that never ran (ERNDL-1781 round 5)", () => {
	const A = 'export default "VALUE_A";';
	const B = 'export default "VALUE_B";';
	const step = (kind: string): RolloutStep => ({ name: kind, kinds: [kind], reload: async () => ({ hosts: [] }) });
	const failing: RolloutStep = {
		...step("worker"),
		reload: async () => ({ hosts: [{ kind: "failed", host: "w1", error: new Error("test: delivery failed") }] }),
	};

	/** The component over a root holding `files`, as in the rounds before. */
	async function probed(files: Readonly<Record<string, string>>) {
		const root = await realpath(await tempRoot());
		await writeFiles(root, files);
		await settleFileEvents();
		const plugins = createPlugins({ roots: [root], kinds: kindsOf(HOST_PACKAGES), onError: () => {} }, context);
		const at = (path: string) => join(root, ...path.split("/"));
		const link = (path: string, target: string) => {
			mkdirSync(dirname(at(path)), { recursive: true });
			rmSync(at(path), { force: true });
			symlinkSync(target, at(path), "file");
		};
		const marks = async () => {
			await plugins.changedBase(context);
			return plugins.state.value;
		};
		const script = () => {
			const built = plugins.current("worker")?.[0]?.built;
			if (built?.kind !== "script") throw new Error("test: no script");
			return built;
		};
		return { plugins, at, link, marks, script };
	}

	it("records the link esbuild's resolution went through and builds again when it is retargeted", async () => {
		for (const [specifier, chosen, first, second] of [
			["./chosen.ts", "chosen.ts", "chosen.js", "two.js"],
			["./chosen", "chosen.ts", "chosen.js", "two.js"],
			["./chosen", "chosen/index.ts", "chosen/index.js", "chosen/two.js"],
			["./chosen.js", "chosen.ts", "first.ts", "second.ts"],
			["./chosen.mjs", "chosen.mts", "first.mts", "second.mts"],
			["./chosen", "chosen.ts", "first.js", "two.js"],
		] as const) {
			const { plugins, at, link, marks, script } = await probed({
				"a/worker.ts": `export { default } from "${specifier}";`,
				[`a/${first}`]: A,
				[`a/${second}`]: B,
			});
			link(`a/${chosen}`, basename(first));
			await plugins.scripts("worker", context);
			expect(script().source).toContain("VALUE_A");
			expect(script().links).toContain(at(`a/${chosen}`));
			link(`a/${chosen}`, basename(second));
			expect((await marks()).dirty).toEqual(["a"]);
			await plugins.apply([step("worker")], context);
			expect(script().source).toContain("VALUE_B");
			plugins.close();
		}
	});

	it("keeps nothing pending for a failed build that never had a script, whichever way its rollout went", async () => {
		const stopping: RolloutStep = {
			...step("worker"),
			reload: async () => {
				throw new Error("test: the step stopped");
			},
		};
		const serverFailing: RolloutStep = {
			...step("server"),
			reload: async () => ({ hosts: [{ kind: "failed", host: "s1", error: new Error("test: delivery failed") }] }),
		};
		for (const steps of [[stopping], [step("worker"), serverFailing], [step("worker")]]) {
			const { plugins, at, marks } = await probed({});
			await plugins.scripts("worker", context);
			await plugins.scripts("server", context);
			mkdirSync(at("a"), { recursive: true });
			writeFileSync(at("a/worker.ts"), "this is not valid");
			if (steps.length > 1) writeFileSync(at("a/server.ts"), A);
			await plugins.apply(steps, context);
			expect(plugins.current("worker")?.[0]?.built.kind).toBe("failed");
			rmSync(at("a"), { recursive: true });
			await plugins.apply([failing, step("server")], context);
			expect((await marks()).dirty).toEqual([]);
			expect((await plugins.build([], context)).removed).toEqual([]);
			plugins.close();
		}
	});
});

describe("one scan for a start: rescans of parts, ignored names and test folders, compared with disk", () => {
	/** A component over `root` with its worker set made (every plugin built and running), and its marks after a verify. */
	async function started(root: string) {
		const plugins = createPlugins({ roots: [root], kinds: kindsOf({}), onError: () => {} }, context);
		await plugins.scripts("worker", context);
		const dirty = async () => {
			await plugins.changedBase(context);
			return plugins.state.value.dirty;
		};
		return { plugins, dirty };
	}

	/** A worker facet reading `v` from `path`. */
	const reading = (path: string) => `import { v } from "${path}";\nexport default { setup: () => v };`;

	it("marks a plugin whose folder gained a directory another plugin's build listed alone first", async () => {
		const root = await realpath(await tempRoot());
		const p = await writePlugin(root, "p", { "worker.ts": "export default {};" });
		await writePlugin(root, "b", { "worker.ts": "export default {};" });
		io.deaf = true;
		const { plugins, dirty } = await started(root);
		try {
			expect(await dirty()).toEqual([]);
			await writeFiles(p, { "lib/new.ts": 'export const v = "one";' });
			await writeFile(join(root, "b", "worker.ts"), reading("../p/lib/new.ts"));
			await plugins.build(["b"], context);
			expect(await dirty()).toContain("p");
		} finally {
			io.deaf = false;
			plugins.close();
		}
	});

	it("marks a plugin whose copied file's folder went again after a build read it back, watching or not", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "p", { "worker.ts": reading("../lib/dir/n.ts") });
		const lib = join(root, "lib");
		const put = () => writeFiles(root, { "lib/dir/n.ts": 'export const v = "one";' });
		await put();
		io.exhausted = true;
		const { plugins, dirty } = await started(root);
		io.exhausted = false;
		try {
			expect(await dirty()).toEqual([]);
			await rm(lib, { recursive: true });
			expect(await dirty()).toEqual(["p"]);
			await put();
			expect((await plugins.build(["p"], context)).facets[0]?.kind).toBe("script");
			await rm(lib, { recursive: true });
			expect(await dirty()).toEqual(["p"]);
		} finally {
			plugins.close();
		}
	});

	it("starts clean with a node_modules folder in a plugin: no scan names it", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "p", { "worker.ts": "export default {};", "node_modules/lib/index.js": "1" });
		const { plugins, dirty } = await started(root);
		try {
			expect(await dirty()).toEqual([]);
		} finally {
			plugins.close();
		}
	});

	it("watches a test folder a facet reads from: a file resolution now prefers there marks it", async () => {
		const root = await realpath(await tempRoot());
		const p = await writePlugin(root, "p", {
			"worker.ts": reading("./test/fixture"),
			"test/fixture/index.ts": 'export const v = "one";',
		});
		const { plugins, dirty } = await started(root);
		try {
			expect(await dirty()).toEqual([]);
			await writeFile(join(p, "test", "fixture.ts"), 'export const v = "two";');
			expect(await dirty()).toEqual(["p"]);
		} finally {
			plugins.close();
		}
	});

	it("leaves a plugin's other facet clean when one of its facets starts reading from its test folder", async () => {
		const root = await realpath(await tempRoot());
		const p = await writePlugin(root, "p", {
			"worker.ts": reading("./test/fixture"),
			"test/fixture/index.ts": 'export const v = "one";',
			"server.ts": "export default {};",
		});
		const plugins = createPlugins({ roots: [root], kinds: kindsOf({}), onError: () => {} }, context);
		const dirty = async () => {
			await plugins.changedBase(context);
			return plugins.state.value.dirty;
		};
		try {
			await plugins.scripts("server", context);
			expect(await dirty()).toEqual([]);
			await plugins.scripts("worker", context);
			expect(await dirty()).toEqual([]);
			await writeFile(join(p, "test", "fixture.ts"), 'export const v = "two";');
			expect(await dirty()).toEqual(["p"]);
		} finally {
			plugins.close();
		}
	});

	it("leaves a plugin copying another's contract clean when that other's facet starts reading from its test folder", async () => {
		const root = await realpath(await tempRoot());
		const p = await writePlugin(root, "p", {
			"worker.ts": reading("./test/fixture"),
			"test/fixture/index.ts": 'export const v = "one";',
			"server.ts": "export default {};",
			"contract.ts": 'export const v = "one";',
		});
		await writePlugin(root, "b", { "server.ts": reading("../p/contract.ts") });
		const plugins = createPlugins({ roots: [root], kinds: kindsOf({}), onError: () => {} }, context);
		const dirty = async () => {
			await plugins.changedBase(context);
			return plugins.state.value.dirty;
		};
		try {
			await plugins.scripts("server", context);
			expect(await dirty()).toEqual([]);
			await plugins.scripts("worker", context);
			expect(await dirty()).toEqual([]);
			await writeFile(join(p, "test", "fixture.ts"), 'export const v = "two";');
			expect(await dirty()).toEqual(["p"]);
		} finally {
			plugins.close();
		}
	});

	/**
	 * A component over an installed root with `polls` and a source root with `mine`, whose worker and server facets copy
	 * polls' contract, a file of a folder nothing watches before a facet that copied it runs; its marks after a verify.
	 */
	async function copying() {
		const app = await realpath(await tempRoot());
		await writeFiles(app, {
			"package.json": JSON.stringify({
				name: "@acme/app",
				exports: { "./v3/*": { source: "./plugins/*/contract.ts", default: "./dist/*.js" } },
			}),
			"plugins/polls/contract.ts": 'export const v = "one";',
			"plugins/polls/worker.ts": "export default {};",
		});
		const user = await realpath(await tempRoot());
		const facet = reading("@acme/app/v3/polls");
		await writePlugin(user, "mine", { "worker.ts": facet, "server.ts": facet });
		const plugins = createPlugins(
			{
				roots: [{ path: join(app, "plugins"), installed: true }, user],
				api: { name: "@acme/app", versions: ["v3"], files: { dir: app, modules: [], conditions: ["source"] } },
				kinds: kindsOf({}),
				onError: () => {},
			},
			context,
		);
		const dirty = async () => {
			await plugins.changedBase(context);
			return plugins.state.value.dirty;
		};
		return { plugins, contract: join(app, "plugins", "polls", "contract.ts"), dirty };
	}

	/**
	 * Ends the first build of the server's facet once `watched` resolved and the folder of `contract`, not listed as that
	 * build started, is; `read` resolves once the build read its files.
	 */
	function endsOnceListed(contract: string, watched: Promise<unknown>) {
		const read = Promise.withResolvers<void>();
		const real = PluginWatcher.prototype.built;
		let first = true;
		const spy = vi.spyOn(PluginWatcher.prototype, "built").mockImplementation(async function (
			this: PluginWatcher,
			plugin,
			built,
			start,
			context,
		) {
			if (built.facet === "server" && first) {
				first = false;
				expect(start.layout.names.get(dirname(contract))).toBeUndefined();
				read.resolve();
				await watched;
				await this.verify(context);
				expect((await this.building(plugin, context)).layout.names.get(dirname(contract))).toBeDefined();
			}
			return real.call(this, plugin, built, start, context);
		});
		return { read: read.promise, spy };
	}

	it("starts clean when a folder a facet copied from is first watched, for another facet, while it builds", async () => {
		const { plugins, contract, dirty } = await copying();
		const watched = Promise.withResolvers<void>();
		const { read, spy } = endsOnceListed(contract, watched.promise);
		try {
			const server = plugins.scripts("server", context);
			await read;
			await plugins.scripts("worker", context);
			watched.resolve();
			await server;
			expect(await dirty()).toEqual([]);
			// The folder is part of what the server's facet compares: a name that comes there marks it.
			await writeFile(join(dirname(contract), "more.ts"), "");
			expect(await dirty()).toEqual(["mine"]);
		} finally {
			spy.mockRestore();
			plugins.close();
		}
	});

	it("leaves nothing to apply after an apply that makes the first sets of two kinds, one after the other", async () => {
		const { plugins, contract, dirty } = await copying();
		const { spy } = endsOnceListed(contract, Promise.resolve());
		const first = (kind: string): RolloutStep => ({
			name: kind,
			kinds: [kind],
			reload: async () => {
				await plugins.scripts(kind, context);
				return { hosts: [] };
			},
		});
		try {
			// As at a server's start: the plugins are discovered, and nothing of these two kinds runs yet.
			await plugins.scripts("web", context);
			await plugins.apply([first("worker"), first("server")], context);
			expect(await dirty()).toEqual([]);
			await writeFile(contract, 'export const v = "two";');
			expect(await dirty()).toEqual(["mine"]);
		} finally {
			spy.mockRestore();
			plugins.close();
		}
	});

	it("starts clean when another plugin's build reading a test folder ends while the folder's owner builds", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "p", {
			"worker.ts": "export default {};",
			"test/fixture/index.ts": 'export const v = "one";',
		});
		await writePlugin(root, "b", { "worker.ts": reading("../p/test/fixture") });
		// Orders the builds' ends: the reader's first (it lists the folder), then the owner's.
		const listed = Promise.withResolvers<void>();
		const real = PluginWatcher.prototype.built;
		const spy = vi.spyOn(PluginWatcher.prototype, "built").mockImplementation(async function (
			this: PluginWatcher,
			plugin,
			built,
			start,
			context,
		) {
			if (plugin.name === "p") await listed.promise;
			const outcome = await real.call(this, plugin, built, start, context);
			if (plugin.name === "b") listed.resolve();
			return outcome;
		});
		const { plugins, dirty } = await started(root);
		try {
			expect(await dirty()).toEqual([]);
		} finally {
			spy.mockRestore();
			plugins.close();
		}
	});

	it("starts clean when a second facet reading a test folder starts while the first one's unskip still lists it", async () => {
		const root = await realpath(await tempRoot());
		const p = await writePlugin(root, "p", {
			"worker.ts": reading("./test/fixture"),
			"server.ts": reading("./test/fixture"),
			"test/fixture/index.ts": 'export const v = "one";',
		});
		const tests = join(p, "test");
		// The first reader's listing of the unskipped folder held until the second reader's build has started.
		const entered = Promise.withResolvers<void>();
		const second = Promise.withResolvers<void>();
		let lists = 0;
		const list = ContentReads.prototype.list;
		const gate = vi.spyOn(ContentReads.prototype, "list").mockImplementation(async function (
			this: ContentReads,
			path,
			ctx,
		) {
			if (path === tests && ++lists === 2) {
				entered.resolve();
				await second.promise;
			}
			return list.call(this, path, ctx);
		});
		const building = PluginWatcher.prototype.building;
		const start = vi.spyOn(PluginWatcher.prototype, "building").mockImplementation(async function (
			this: PluginWatcher,
			plugin,
			ctx,
		) {
			if (lists >= 2) second.resolve();
			return building.call(this, plugin, ctx);
		});
		const plugins = createPlugins({ roots: [root], kinds: kindsOf({}), onError: () => {} }, context);
		try {
			const server = plugins.scripts("server", context);
			await entered.promise;
			const worker = plugins.scripts("worker", context);
			for (const scripts of await Promise.all([server, worker])) expect(scripts[0]!.built.kind).toBe("script");
			await plugins.changedBase(context);
			expect(plugins.state.value.dirty).toEqual([]);
		} finally {
			second.resolve();
			gate.mockRestore();
			start.mockRestore();
			plugins.close();
		}
	});

	it("starts clean with a test folder that is a link itself, and marks it retargeted", async () => {
		const root = await realpath(await tempRoot());
		const p = await writePlugin(root, "p", {
			"worker.ts": reading("./test/fixture.ts"),
			"a/fixture.ts": 'export const v = "one";',
			"b/fixture.ts": 'export const v = "two";',
		});
		symlinkSync("a", join(p, "test"), "dir");
		const { plugins, dirty } = await started(root);
		try {
			expect(await dirty()).toEqual([]);
			await rm(join(p, "test"));
			symlinkSync("b", join(p, "test"), "dir");
			expect(await dirty()).toEqual(["p"]);
		} finally {
			plugins.close();
		}
	});

	it("starts clean with two plugins reading one test folder at once; an edit there marks its importers only", async () => {
		const root = await realpath(await tempRoot());
		const p = await writePlugin(root, "p", {
			"worker.ts": reading("./test/fixture"),
			"test/fixture/index.ts": 'export const v = "one";',
		});
		await writePlugin(root, "b", { "worker.ts": reading("../p/test/fixture") });
		const q = await writePlugin(root, "q", { "worker.ts": "export default {};", "test/q.test.ts": "" });
		const { plugins, dirty } = await started(root);
		try {
			expect(await dirty()).toEqual([]);
			// A file added to the test folder: a listing both importers compare (`b` an index file's parent), `q` none.
			await writeFile(join(p, "test", "notes.md"), "");
			expect(await dirty()).toEqual(["b", "p"]);
			await rm(join(p, "test", "notes.md"));
			expect(await dirty()).toEqual([]);
			await writeFile(join(p, "test", "fixture", "index.ts"), 'export const v = "two";');
			expect(await dirty()).toEqual(["b", "p"]);
			await writeFile(join(p, "test", "fixture", "index.ts"), 'export const v = "one";');
			await writeFile(join(q, "test", "q.test.ts"), "edited");
			expect(await dirty()).toEqual([]);
		} finally {
			plugins.close();
		}
	});

	it("starts clean with a facet reading through a link in its test folder, and marks the link retargeted", async () => {
		const root = await realpath(await tempRoot());
		const p = await writePlugin(root, "p", {
			"worker.ts": reading("./test/fixture.ts"),
			"test/a.ts": 'export const v = "one";',
			"test/b.ts": 'export const v = "two";',
		});
		symlinkSync("a.ts", join(p, "test", "fixture.ts"));
		const { plugins, dirty } = await started(root);
		try {
			expect(await dirty()).toEqual([]);
			await rm(join(p, "test", "fixture.ts"));
			symlinkSync("b.ts", join(p, "test", "fixture.ts"));
			expect(await dirty()).toEqual(["p"]);
		} finally {
			plugins.close();
		}
	});
});

describe("roots in a stack: specificity (ERNDL-1839)", () => {
	const KINDS = {
		server: { platform: "node", hostPackages: [] },
		worker: { platform: "node", hostPackages: [] },
	} as const;
	const facet = (label: string) => `export default { setup() { return ${JSON.stringify(label)}; } };`;
	const stopsAtServer: RolloutStep = {
		name: "server",
		kinds: ["server"],
		reload: async () => {
			throw new Error("stopped");
		},
	};
	const quiet = (kinds: readonly string[]): RolloutStep => ({
		name: kinds.join(),
		kinds,
		reload: async () => ({ hosts: [] }),
	});

	/** The component over two roots of the stack "owner" (the Pi's own first), what it reported; `install`: its npm. */
	const stacked = async (install?: PluginsOptions["install"]) => {
		const own = await realpath(await tempRoot());
		const shared = await realpath(await tempRoot());
		await settleFileEvents();
		const reported: PluginsError[] = [];
		const roots: PluginRoot[] = [
			{ path: own, stack: "owner" },
			{ path: shared, stack: "owner" },
		];
		const plugins = createPlugins(
			{
				roots,
				kinds: KINDS,
				...(install === undefined ? {} : { install }),
				onError: (error) => reported.push(error),
			},
			context,
		);
		return { own, shared, plugins, reported };
	};

	/** A discovery that builds nothing (its plugin is unknown): a scoped apply of another plugin, as far as `a` goes. */
	const discoverOnly = (plugins: Plugins) =>
		expect(plugins.installDependencies("unknown", context)).rejects.toThrow('no plugin "unknown"');

	/** The files `script`'s build read. */
	const inputsOf = ({ built }: { readonly built: Build.BuiltFacet }) =>
		built.kind === "script" ? built.inputs.map(({ file }) => file) : [];

	it("pairs a kind's first set with the build of the copy that wins now, after a rollout stopped before it: both ways (R4-1)", async () => {
		for (const way of ["own arrives", "own goes"] as const) {
			const { own, shared, plugins } = await stacked();
			try {
				await writeFiles(join(shared, "a"), { "worker.ts": facet("shared") });
				if (way === "own goes") await writeFiles(join(own, "a"), { "worker.ts": facet("own") });
				await settleFileEvents();
				// Builds `a`'s worker facet; the rollout stops before the worker set is made.
				const stopped = await plugins.apply([stopsAtServer, quiet(["worker"])], context);
				expect(stopped.stopped?.step).toBe("server");
				expect(plugins.current("worker")).toBeUndefined();
				if (way === "own arrives") await writeFiles(join(own, "a"), { "worker.ts": facet("own") });
				else rmSync(join(own, "a"), { recursive: true });
				await settleFileEvents();
				await discoverOnly(plugins);
				const winner = join(way === "own arrives" ? own : shared, "a");
				const [script] = await plugins.scripts("worker", context);
				expect(script!.plugin.dir).toBe(winner);
				expect(inputsOf(script!)).toEqual([join(winner, "worker.ts")]);
				await plugins.apply([quiet(["server", "worker"])], context);
				expect(inputsOf(plugins.current("worker")![0]!)).toEqual([join(winner, "worker.ts")]);
				expect(plugins.state.value.dirty).toEqual([]);
			} finally {
				plugins.close();
			}
		}
	});

	it("keeps a copy from a shadowed linked plugin the root's own: own arrives, goes, then the shared folder goes", async () => {
		const { own, shared, plugins } = await stacked();
		const elsewhere = await realpath(await tempRoot());
		try {
			await writeFiles(join(elsewhere, "a"), {
				"contract.ts": 'export const label = "one";',
				"server.ts": facet("a"),
			});
			symlinkSync(join(elsewhere, "a"), join(shared, "a"));
			await writeFiles(join(shared, "b"), {
				"server.ts": 'import { label } from "../a/contract.ts";\nexport default { setup() { return label; } };',
			});
			await settleFileEvents();
			const steps = [quiet(["server"])];
			await plugins.scripts("server", context);
			const dirty = async () => {
				await plugins.changedBase(context);
				return plugins.state.value.dirty;
			};
			const editContract = async (label: string) => {
				await writeFile(join(elsewhere, "a", "contract.ts"), `export const label = "${label}";`);
				expect(await dirty()).toContain("b");
				await plugins.apply(steps, context);
				expect(await dirty()).toEqual([]);
			};
			// Own `a` arrives: the shared one is shadowed, and `b`'s copy of its contract stays legal in a fresh build.
			await writeFiles(join(own, "a"), { "server.ts": facet("own") });
			await plugins.apply(steps, context);
			expect(plugins.discovery.shadowed.map(({ plugin }) => plugin.dir)).toEqual([join(elsewhere, "a")]);
			const fresh = await plugins.build(["b"], context);
			expect(fresh.facets.map(({ plugin, kind }) => [plugin, kind])).toEqual([["b", "script"]]);
			await editContract("two");
			// Own `a` goes: the shared one wins and is built.
			rmSync(join(own, "a"), { recursive: true });
			const back = await plugins.apply(steps, context);
			expect(back.stopped).toBeUndefined();
			expect(plugins.current("server")!.find(({ plugin }) => plugin.name === "a")!.plugin.dir).toBe(
				join(elsewhere, "a"),
			);
			await editContract("three");
			// The shared folder goes: `b` read a file of a plugin directory gone, and is latched as a reader.
			unlinkSync(join(shared, "a"));
			const latched = await plugins.build([], context);
			expect(latched.removed).toEqual(["a"]);
			expect(latched.facets.map(({ plugin, kind }) => [plugin, kind])).toEqual([["b", "failed"]]);
		} finally {
			plugins.close();
		}
	});

	it("asks for no install when another copy wins the name, packaged or not, both ways; nor when it comes and goes again (R4-2)", async () => {
		for (const packaged of ["own", "shared"] as const) {
			const { own, shared, plugins } = await stacked();
			try {
				const copy = (root: string, label: string) =>
					root === (packaged === "own" ? own : shared)
						? writePlugin(root, "a", { "server.ts": facet(label) }, { version: label })
						: writeFiles(join(root, "a"), { "server.ts": facet(label) });
				await copy(own, "1.0.0");
				await copy(shared, "2.0.0");
				await settleFileEvents();
				const marks = async () => {
					await plugins.apply([quiet(["server"])], context);
					return plugins.state.value;
				};
				expect(await marks()).toMatchObject({ dirty: [], install: [] });
				rmSync(join(own, "a"), { recursive: true });
				expect(await marks()).toMatchObject({ dirty: [], install: [] });
				expect(plugins.current("server")![0]!.plugin.dir).toBe(join(shared, "a"));
				await copy(own, "3.0.0");
				expect(await marks()).toMatchObject({ dirty: [], install: [] });
				rmSync(join(own, "a"), { recursive: true });
				expect(await marks()).toMatchObject({ dirty: [], install: [] });
			} finally {
				plugins.close();
			}
		}
	});

	it("builds a plugin whose winner a discovery queued before the build's own published (Opus S1, Astra M1)", async () => {
		const { own, shared, plugins } = await stacked(NO_NPM);
		try {
			await writeFiles(join(shared, "x"), { "server.ts": facet("shared") });
			const y = await writePlugin(shared, "y", { "server.ts": facet("y") }, { dependencies: {} });
			await plugins.scripts("server", context);
			await writeFiles(join(own, "x"), { "server.ts": facet("own") });
			await settleFileEvents();
			// An install's discovery, held at a read of `y`'s package.json, finds own `x`.
			holdRead(join(y, "package.json"));
			const installing = plugins.installDependencies("y", context);
			await reads.reached.promise;
			// A build called now (as an apply does once it read its marks) compares with the discovery as of its call.
			const building = plugins.build([], context);
			reads.resume.resolve();
			await installing;
			const built = await building;
			expect(built.plugins.x?.dir).toBe(join(own, "x"));
			expect(built.facets.map(({ plugin }) => plugin)).toContain("x");
		} finally {
			plugins.close();
		}
	});

	it("latches no copy that won a name while an install of the other copy ran, nor a build started after it (Astra)", async () => {
		const npm = await heldNpm();
		const { own, shared, plugins } = await stacked(npm.install);
		try {
			await writePlugin(
				shared,
				"x",
				{ "server.ts": facet("shared"), "contract.ts": 'export { msg } from "dep";' },
				{ dependencies: { dep: "1.0.0" } },
			);
			await writePackage(join(shared, "x"), "dep", { "index.js": 'exports.msg = "hi";' });
			// `y` has a worker facet only, which bundles `dep` through `x`'s contract: no worker set exists yet.
			await writeFiles(join(shared, "y"), {
				"worker.ts": 'import { msg } from "../x/contract.ts";\nexport default { setup() { return msg; } };',
			});
			await plugins.scripts("server", context);
			await held(plugins, "x", npm, async () => {
				// Own `x` wins and is applied while the shared copy's install runs.
				await writePlugin(own, "x", { "server.ts": facet("own") }, { dependencies: {} });
				await plugins.apply([quiet(["server"])], context);
				expect(plugins.state.value).toMatchObject({ dirty: [], install: [] });
			});
			expect(plugins.state.value).toMatchObject({ dirty: [], install: [] });
			// The worker kind's first set builds `y` after the install: nothing in it is stale.
			const [script] = await plugins.scripts("worker", context);
			expect(script!.built.kind === "script" ? script!.built.tops : []).toEqual([join(shared, "x")]);
			await plugins.changedBase(context);
			expect(plugins.state.value).toMatchObject({ dirty: [], install: [] });
		} finally {
			plugins.close();
		}
	});

	it("removes only the selected name a broken repository of a root with only claims; the shared sibling keeps running (Astra)", async () => {
		const own = await realpath(await tempRoot());
		const shared = await realpath(await tempRoot());
		const listing = JSON.stringify({ chord: { plugins: ["a", "b"] } });
		await writeFiles(own, { "suite/package.json": listing, "suite/a/server.ts": facet("own a") });
		await writeFiles(shared, {
			"suite/package.json": listing,
			"suite/a/server.ts": facet("shared a"),
			"suite/b/server.ts": facet("shared b"),
		});
		await settleFileEvents();
		const roots: PluginRoot[] = [
			{ path: own, stack: "owner", only: ["suite/a"] },
			{ path: shared, stack: "owner" },
		];
		const plugins = createPlugins({ roots, kinds: KINDS, onError: () => {} }, context);
		try {
			const named = (scripts: readonly { readonly plugin: { readonly name: string; readonly dir: string } }[]) =>
				scripts.map(({ plugin }) => [plugin.name, plugin.dir]);
			expect(named(await plugins.scripts("server", context))).toEqual([
				["suite/a", join(own, "suite", "a")],
				["suite/b", join(shared, "suite", "b")],
			]);
			await writeFile(join(own, "suite", "package.json"), "{");
			const shipped: string[][] = [];
			const step: RolloutStep = {
				name: "server",
				kinds: ["server"],
				reload: async (built) => {
					shipped.push([...built.removed]);
					return { hosts: [] };
				},
			};
			await plugins.apply([step], context);
			expect(shipped).toEqual([["suite/a"]]);
			expect(named(plugins.current("server")!)).toEqual([["suite/b", join(shared, "suite", "b")]]);
		} finally {
			plugins.close();
		}
	});

	it("loads no shared copy of a selected repository whose listing turns empty (Astra)", async () => {
		const own = await realpath(await tempRoot());
		const shared = await realpath(await tempRoot());
		await writeFiles(own, {
			"suite/package.json": JSON.stringify({ chord: { plugins: ["."] } }),
			"suite/server.ts": facet("own"),
		});
		await writeFiles(shared, { "suite/server.ts": facet("shared") });
		await settleFileEvents();
		const roots: PluginRoot[] = [
			{ path: own, stack: "owner", only: ["suite"] },
			{ path: shared, stack: "owner" },
		];
		const plugins = createPlugins({ roots, kinds: KINDS, onError: () => {} }, context);
		try {
			expect((await plugins.scripts("server", context))[0]!.plugin.root).toBe(own);
			await writeFiles(own, { "suite/package.json": JSON.stringify({ chord: { plugins: [] } }) });
			expect((await plugins.apply([quiet(["server"])], context)).stopped).toBeUndefined();
			expect(plugins.current("server")).toEqual([]);
		} finally {
			plugins.close();
		}
	});

	it("keeps a root's stack with its last complete listing when its discovery finds no descriptor", async () => {
		await deaf(async () => {
			const { own, shared, plugins, reported } = await stacked();
			try {
				const manifest = join(await writePlugin(own, "a", { "server.ts": facet("own") }), "package.json");
				await writePlugin(shared, "a", { "server.ts": facet("shared") });
				await plugins.scripts("server", context);
				io.unavailable.add(`readFile ${manifest}`);
				await plugins.apply([quiet(["server"])], context);
				expect(reported.map(({ kind }) => kind)).toEqual(["compare_failed"]);
				expect(plugins.discovery.shadowed.map(({ plugin, by }) => [plugin.dir, by])).toEqual([
					[join(shared, "a"), join(own, "a")],
				]);
				expect(plugins.discovery.problems).toEqual([]);
			} finally {
				io.unavailable.clear();
				plugins.close();
			}
		});
	});
});

/** A host as `createHost` makes it. */
type AnyHost = ReturnType<typeof createHost>;

describe("a selection of plugins (ERNDL-1839)", () => {
	const off = (...names: string[]): Map<string, PluginChoice> =>
		new Map(names.map((name) => [name, { kind: "exclude", reason: "Turned off" }]));

	/**
	 * The component over `roots`, whose `select` answers `answer(found)` (by default the map `choices` holds now); every
	 * `found` it was asked with recorded in `asked`.
	 */
	const selecting = async (
		roots: readonly PluginRoot[],
		options: {
			readonly answer?: (found: Discovery) => Promise<ReadonlyMap<string, PluginChoice>>;
			readonly install?: PluginsOptions["install"];
		} = {},
	) => {
		await settleFileEvents();
		const asked: Discovery[] = [];
		const state = { choices: new Map<string, PluginChoice>() as ReadonlyMap<string, PluginChoice> };
		const answer = options.answer ?? (async () => state.choices);
		const plugins = createPlugins(
			{
				roots,
				kinds: kindsOf(HOST_PACKAGES),
				...(options.install === undefined ? {} : { install: options.install }),
				select: (found) => {
					asked.push(found);
					return answer(found);
				},
				onError: () => {},
			},
			context,
		);
		await settleFileEvents();
		return { plugins, asked, state };
	};

	/** A facet serving `test.<name>` labelled `label`. */
	const serving = (name: string, label: string) =>
		[
			'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
			`const T = local("test.${name}", { version: 1, params: {}, members: { label: str() } });`,
			`export default defineFacet((host) => host.serve(T, () => ({ label: constant(${JSON.stringify(label)}) })));`,
		].join("\n");
	const typeOf = (name: string) => local(`test.${name}`, { version: 1, params: {}, members: { label: str() } });
	const load = (plugins: Plugins, host: AnyHost, kind: string) =>
		plugins.load(host, { kind, core: [], modules: HOST_PACKAGES }, context);
	const marks = async (plugins: Plugins) => {
		await plugins.changedBase(context);
		return plugins.state.value;
	};

	it("never builds or evaluates an excluded plugin on any host; a file of it another plugin imports evaluates there", async () => {
		const root = await tempRoot();
		const marker = (kind: string) => `globalThis.__chord1839 = "${kind}";\nthrow new Error("${kind} evaluated");`;
		await writePlugin(root, "a", {
			"contract.ts": 'export const label = "from a";',
			"server.ts": marker("server"),
			"worker.ts": marker("worker"),
			"web.ts": marker("web"),
		});
		await writePlugin(root, "b", {
			"server.ts": [
				'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
				'import { label } from "../a/contract.ts";',
				'const T = local("test.b", { version: 1, params: {}, members: { label: str() } });',
				"export default defineFacet((host) => host.serve(T, () => ({ label: constant(label) })));",
			].join("\n"),
		});
		const { plugins, state } = await selecting([root]);
		state.choices = off("a");
		const count = builds.count;
		const [onServer, onWorker] = [createHost({ onError: () => {} }), createHost({ onError: () => {} })];
		expect((await load(plugins, onServer, "server")).failed).toEqual([]);
		expect((await load(plugins, onWorker, "worker")).failed).toEqual([]);
		expect(await plugins.scripts("web", context)).toEqual([]);
		expect(builds.count - count).toBe(1);
		expect((globalThis as { __chord1839?: string }).__chord1839).toBeUndefined();
		expect((await onServer.get(typeOf("b"), {}, context)).label.value).toBe("from a");
		expect(plugins.discovery.excluded.map(({ plugin, reason }) => [plugin.name, reason])).toEqual([
			["a", "Turned off"],
		]);
		expect(plugins.discovery.problems).toEqual([]);
		await onServer.close(context);
		await onWorker.close(context);
		plugins.close();
	});

	it("asks select once per discovery with the merged discovery: a name passed once, the shadowed copy apart, problems attributed", async () => {
		const own = await realpath(await tempRoot());
		const shared = await realpath(await tempRoot());
		const other = await realpath(await tempRoot());
		await writePlugin(own, "x", { "server.ts": "export default {};" });
		await writePlugin(shared, "x", { "server.ts": "export default {};" });
		await writePlugin(shared, "y", { "server.ts": "export default {};" });
		await writePlugin(other, "y", { "server.ts": "export default {};" });
		await writeFiles(other, { "bad/package.json": "{ not json", "bad/server.ts": "" });
		const { plugins, asked } = await selecting([
			{ path: own, stack: "owner" },
			{ path: shared, stack: "owner" },
			other,
		]);
		await plugins.build([], context);
		expect(asked).toHaveLength(1);
		const [found] = asked;
		expect(found!.plugins.map(({ name, root }) => [name, root])).toEqual([
			["x", own],
			["y", shared],
		]);
		expect(found!.shadowed.map(({ plugin, by }) => [plugin.dir, by])).toEqual([[join(shared, "x"), join(own, "x")]]);
		expect(found!.problems.map(({ root, entry, claim }) => [root, entry, claim?.name])).toEqual(
			expect.arrayContaining([
				[other, "bad", "bad"],
				[other, "y", undefined],
			]),
		);
		await plugins.apply([NO_PAGES], context);
		expect(asked).toHaveLength(2);
		plugins.close();
	});

	it("fails a discovery when select rejects: the first use rejects with its error and the next asks again; an apply ships nothing", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		let fails = true;
		const failing = new Error("the policy could not be read");
		const { plugins } = await selecting([root], {
			answer: async () => {
				if (fails) throw failing;
				return new Map();
			},
		});
		const host = createHost({ onError: () => {} });
		expect(await rejection(load(plugins, host, "worker"))).toBe(failing);
		fails = false;
		expect((await load(plugins, host, "worker")).failed).toEqual([]);
		await itemPlugin(root, "a", "a2");
		fails = true;
		const { steps, shipped } = recordingSteps();
		expect(await rejection(plugins.apply(steps, context))).toBe(failing);
		expect(await rejection(plugins.applyOnly((name) => name === "a", steps, context))).toBe(failing);
		expect(shipped).toEqual([]);
		fails = false;
		await plugins.apply(steps, context);
		expect(shipped).toEqual([["worker"], ["worker"]]);
		await host.close(context);
		plugins.close();
	});

	it("ends the waits on a select that never settles at the close: the load, an apply queued behind it; its late answer installs nothing", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const held = Promise.withResolvers<ReadonlyMap<string, PluginChoice>>();
		const { plugins, asked } = await selecting([root], { answer: () => held.promise });
		const host = createHost({ onError: () => {} });
		const loading = rejection(load(plugins, host, "worker"));
		const applying = rejection(plugins.apply([NO_PAGES], context));
		await waitFor(() => expect(asked).toHaveLength(1));
		plugins.close();
		expect(String(await loading)).toContain("plugins: the component closed");
		expect(await applying).toBeInstanceOf(Error);
		held.resolve(off("a"));
		await flushed();
		expect(plugins.discovery).toMatchObject({ plugins: [], excluded: [], choices: undefined });
		expect(asked).toHaveLength(1);
		await host.close(context);
	});

	it("runs discoveries in order: a caller that stops waiting leaves its place, the next starts once the one before installed", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const answers: { readonly found: Discovery; readonly release: (choices: Map<string, PluginChoice>) => void }[] =
			[];
		const { plugins } = await selecting([root], {
			answer: (found) => {
				const held = Promise.withResolvers<Map<string, PluginChoice>>();
				answers.push({ found, release: held.resolve });
				return held.promise;
			},
		});
		const first = plugins.build([], context);
		await waitFor(() => expect(answers).toHaveLength(1));
		const controller = new AbortController();
		const second = rejection(plugins.build([], withAbortSignal(controller.signal, context)));
		const third = plugins.build([], context);
		controller.abort(new Error("left"));
		expect(String(await second)).toContain("left");
		await flushed();
		expect(answers).toHaveLength(1);
		const [firstChoices, thirdChoices] = [off("a"), new Map<string, PluginChoice>()];
		answers[0]!.release(firstChoices);
		expect(Object.keys((await first).plugins)).toEqual([]);
		expect(plugins.discovery.choices).toBe(firstChoices);
		await waitFor(() => expect(answers).toHaveLength(2));
		answers[1]!.release(thirdChoices);
		expect(Object.keys((await third).plugins)).toEqual(["a"]);
		expect(plugins.discovery.choices).toBe(thirdChoices);
		plugins.close();
	});

	it("installs an install's held answer (on) before an apply's (off) asked after it: the plugin runs on no host", async () => {
		const root = await tempRoot();
		await writePlugin(root, "a", { "worker.ts": itemSource("a", "a1") }, { dependencies: {} });
		// The install's discovery (the second) is held in its select, its answer taken before.
		const held = Promise.withResolvers<void>();
		const holding = Promise.withResolvers<void>();
		const { plugins, state, asked } = await selecting([root], {
			install: NO_NPM,
			answer: async () => {
				const choices = state.choices;
				if (asked.length === 2) {
					holding.resolve();
					await held.promise;
				}
				return choices;
			},
		});
		const host = createHost({ onError: () => {} });
		await load(plugins, host, "worker");
		const installing = plugins.installDependencies("a", context);
		await holding.promise;
		state.choices = off("a");
		const applied = plugins.apply([plugins.step("worker", host)], context);
		await flushed();
		held.resolve();
		await installing;
		const { steps } = await applied;
		expect(reportOf(steps[0]!.hosts).plugins.removed).toEqual(["a"]);
		expect(plugins.discovery.excluded.map(({ plugin }) => plugin.name)).toEqual(["a"]);
		expect(plugins.current("worker")).toEqual([]);
		expect((await marks(plugins)).dirty).toEqual([]);
		await host.close(context);
		plugins.close();
	});

	it("rejects load for a plugin the app made required, and not for one it made optional in a required root; a worker's runtime alike", async () => {
		const throwing = 'throw new Error("at import");\nexport default {};';
		for (const required of [true, false]) {
			const root = await tempRoot();
			await writePlugin(root, "p", { "worker.ts": throwing });
			await itemPlugin(root, "q", "q1");
			const { plugins, state } = await selecting([{ path: root, required: !required }]);
			state.choices = new Map([["p", { kind: "load", required }]]);
			const hosts = [createHost({ onError: () => {} }), createHost({ onError: () => {} })];
			const loads = [
				load(plugins, hosts[0]!, "worker"),
				plugins
					.scripts("worker", context)
					.then((scripts) =>
						createPluginRuntime().load(
							hosts[1]!,
							{ kind: "worker", core: [], scripts, modules: HOST_PACKAGES },
							context,
						),
					),
			];
			for (const loading of loads) {
				if (required) {
					const error = (await rejection(loading)) as PluginError;
					expect([error.name, error.required.map(({ plugin }) => plugin)]).toEqual(["PluginError", ["p"]]);
				} else expect(failedNames(await loading)).toEqual(["p"]);
			}
			for (const host of hosts) await host.close(context);
			plugins.close();
		}
	});

	it("rejects load for a problem in a required root whatever select answers", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "bad/package.json": "{ not json", "bad/worker.ts": "" });
		await itemPlugin(root, "q", "q1");
		const { plugins, state } = await selecting([{ path: root, required: true }]);
		state.choices = new Map([["q", { kind: "load", required: false }]]);
		const host = createHost({ onError: () => {} });
		const error = (await rejection(load(plugins, host, "worker"))) as PluginError;
		expect(error.problems.map(({ path }) => path)).toEqual([expect.stringContaining(join(root, "bad"))]);
		await host.close(context);
		plugins.close();
	});

	it("keeps a required plugin's old code at an apply whose build fails: reported, dirty, and a fresh host's load rejects naming it", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "r", "r1");
		const { plugins, state } = await selecting([root]);
		state.choices = new Map([["r", { kind: "load", required: true }]]);
		const host = createHost({ onError: () => {} });
		await load(plugins, host, "worker");
		await writeFiles(join(root, "r"), { "worker.ts": "export default {" });
		const { steps } = await plugins.apply([plugins.step("worker", host)], context);
		expect(failedNames(reportOf(steps[0]!.hosts))).toEqual(["r"]);
		expect((await host.get(typeOf("r"), {}, context)).label.value).toBe("r1");
		expect((await marks(plugins)).dirty).toEqual(["r"]);
		const fresh = createHost({ onError: () => {} });
		const error = (await rejection(load(plugins, fresh, "worker"))) as PluginError;
		expect(error.required.map(({ plugin }) => plugin)).toEqual(["r"]);
		await host.close(context);
		await fresh.close(context);
		plugins.close();
	});

	it("removes a running plugin excluded at a scoped apply on every host and adds it back, another plugin's edit pending", async () => {
		const root = await tempRoot();
		await writePlugin(root, "a", {
			"server.ts": serving("a", "a1"),
			"worker.ts": itemSource("a", "a1"),
			"web.ts": "export default 1;",
		});
		await itemPlugin(root, "b", "b1");
		const { plugins, state } = await selecting([root]);
		const [onServer, onWorker] = [createHost({ onError: () => {} }), createHost({ onError: () => {} })];
		await load(plugins, onServer, "server");
		await load(plugins, onWorker, "worker");
		await plugins.scripts("web", context);
		const pages: string[][] = [];
		const web: RolloutStep = {
			name: "web",
			kinds: ["web"],
			reload: async () => {
				pages.push(plugins.current("web")!.map(({ plugin }) => plugin.name));
				return { hosts: [] };
			},
		};
		const steps = [plugins.step("server", onServer), plugins.step("worker", onWorker), web];
		const onlyA = (name: string) => name === "a";
		await itemPlugin(root, "b", "b2");
		state.choices = off("a");
		const removed = await plugins.applyOnly(onlyA, steps, context);
		expect(removed.steps.slice(0, 2).map(({ hosts }) => reportOf(hosts).plugins.removed)).toEqual([["a"], ["a"]]);
		expect(pages).toEqual([[]]);
		expect((await marks(plugins)).dirty).toEqual(["b"]);
		state.choices = new Map();
		const added = await plugins.applyOnly(onlyA, steps, context);
		expect(added.steps.slice(0, 2).map(({ hosts }) => reportOf(hosts).plugins.added)).toEqual([["a"], ["a"]]);
		expect(pages).toEqual([[], ["a"]]);
		expect((await onServer.get(typeOf("a"), {}, context)).label.value).toBe("a1");
		expect((await onWorker.get(typeOf("b"), {}, context)).label.value).toBe("b1");
		expect((await marks(plugins)).dirty).toEqual(["b"]);
		await plugins.apply(steps, context);
		expect((await onWorker.get(typeOf("b"), {}, context)).label.value).toBe("b2");
		expect((await marks(plugins)).dirty).toEqual([]);
		await onServer.close(context);
		await onWorker.close(context);
		plugins.close();
	});

	it("rebuilds no reader of an excluded plugin's contract; once its folder goes while off, the reader is latched", async () => {
		const root = await tempRoot();
		await writePlugin(root, "a", { "contract.ts": titled("one"), "worker.ts": "export default {};" });
		await writePlugin(root, "b", { "worker.ts": reader.replace("polls", "a") });
		const { plugins, state } = await selecting([root]);
		await plugins.scripts("worker", context);
		state.choices = off("a");
		const count = builds.count;
		const result = await plugins.apply([noHosts], context);
		expect(builds.count).toBe(count);
		expect(result.stopped).toBeUndefined();
		expect(plugins.current("worker")!.map(({ plugin }) => plugin.name)).toEqual(["b"]);
		expect((await marks(plugins)).dirty).toEqual([]);
		rmSync(join(root, "a"), { recursive: true });
		const latched = await plugins.build([], context);
		expect(latched.facets.map(({ plugin, kind }) => [plugin, kind])).toEqual([["b", "failed"]]);
		plugins.close();
	});

	it("marks a plugin whose requiredness the app changed after its kind's first set dirty; its next build carries the record", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const { plugins, state } = await selecting([root]);
		await plugins.scripts("worker", context);
		state.choices = new Map([["a", { kind: "load", required: true }]]);
		await expect(plugins.installDependencies("unknown", context)).rejects.toThrow('no plugin "unknown"');
		expect((await marks(plugins)).dirty).toEqual(["a"]);
		await plugins.apply([noHosts], context);
		expect(plugins.current("worker")![0]!.plugin.required).toBe(true);
		expect((await marks(plugins)).dirty).toEqual([]);
		plugins.close();
	});

	it("credits an excluded plugin sharing the install top of the one installed: chosen again, it asks no install", async () => {
		const root = await tempRoot();
		const manifest = { chord: { plugins: ["a", "b"] } };
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify(manifest),
			"a/worker.ts": "export default {};",
			"b/worker.ts": "export default {};",
		});
		const { plugins, state } = await selecting([root], {
			install: NO_NPM,
		});
		state.choices = off("suite/b");
		await plugins.scripts("worker", context);
		await writeFile(join(root, "suite", "package.json"), JSON.stringify({ ...manifest, dependencies: {} }));
		expect((await marks(plugins)).install).toEqual(["suite/a"]);
		await plugins.installDependencies("suite/a", context);
		state.choices = new Map();
		await plugins.apply([noHosts], context);
		expect((await marks(plugins)).install).toEqual([]);
		plugins.close();
	});

	/** A step of `kinds` whose one host failed. */
	const crashing = (kinds: readonly string[]): RolloutStep => ({
		name: kinds.join(),
		kinds,
		reload: async () => ({ hosts: [{ kind: "failed", host: "w1", error: new Error("crashed") }] }),
	});
	const namesOf = (scripts: readonly { readonly plugin: { readonly name: string } }[] | undefined) =>
		scripts?.map(({ plugin }) => plugin.name).sort();

	it("makes a kind's first set again from a discovery published during its builds: excluded, required, turned on (Astra)", async () => {
		const cases = [
			{ how: "excluded", held: "a", from: new Map<string, PluginChoice>(), to: off("a") },
			{
				how: "required",
				held: "a",
				from: new Map<string, PluginChoice>(),
				to: new Map<string, PluginChoice>([["a", { kind: "load", required: true }]]),
			},
			{ how: "turned on", held: "c", from: off("a"), to: new Map<string, PluginChoice>() },
		] as const;
		for (const { how, held: building, from, to } of cases) {
			const root = await realpath(await tempRoot());
			await writePlugin(root, "a", { "worker.ts": "export default {};" });
			await writePlugin(root, "c", { "worker.ts": "export default {};" });
			await writePlugin(root, "b", { "server.ts": "export default {};" }, { dependencies: {} });
			const { plugins, state } = await selecting([root], { install: NO_NPM });
			try {
				state.choices = from;
				await plugins.scripts("server", context);
				// The worker kind's first making waits at a read of `building`'s build.
				holdRead(join(root, building, "worker.ts"));
				const first = plugins.scripts("worker", context);
				await reads.reached.promise;
				state.choices = to;
				// A discovery publishes the new choice while no worker set exists yet.
				await plugins.installDependencies("b", context);
				const server: RolloutStep = {
					name: "server",
					kinds: ["server"],
					reload: async () => {
						reads.resume.resolve();
						await first;
						return { hosts: [] };
					},
				};
				const applied = await plugins.apply([server, noHosts], context);
				expect(applied.stopped).toBeUndefined();
				const worker = plugins.current("worker")!;
				expect([how, namesOf(worker)]).toEqual([how, how === "excluded" ? ["c"] : ["a", "c"]]);
				if (how === "required")
					expect(worker.find(({ plugin }) => plugin.name === "a")!.plugin.required).toBe(true);
				expect((await marks(plugins)).dirty).toEqual([]);
			} finally {
				plugins.close();
			}
		}
	});

	it("builds a plugin a kind's first set, made between two discoveries while the build waited, holds otherwise (Astra)", async () => {
		const quietStep = (kind: string): RolloutStep => ({
			name: kind,
			kinds: [kind],
			reload: async () => ({ hosts: [] }),
		});
		const on = new Map<string, PluginChoice>([["a", { kind: "load", required: true }]]);
		const optional = new Map<string, PluginChoice>([["a", { kind: "load", required: false }]]);
		for (const between of [off("a"), optional]) {
			const root = await tempRoot();
			await writePlugin(root, "a", { "worker.ts": "export default {};" });
			await writePlugin(root, "b", { "web.ts": "export default 1;" }, { dependencies: {} });
			let choice = on;
			let calls = 0;
			const [pause, again] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
			const { plugins } = await selecting([root], {
				install: NO_NPM,
				answer: async () => {
					const snapshot = choice;
					calls++;
					if (calls === 2) await pause.promise;
					else if (calls === 3) await again.promise;
					return snapshot;
				},
			});
			try {
				await plugins.scripts("server", context);
				choice = between;
				// An install's discovery, held in its select, will publish `between`.
				const installing = plugins.installDependencies("b", context);
				await waitFor(() => expect(calls).toBe(2));
				choice = on;
				// The apply reads its marks and, at once, its baseline; its discovery waits behind the install's.
				const marked = vi.spyOn(plugins, "state", "get");
				const applied = plugins.apply([quietStep("server"), noHosts, quietStep("web")], context);
				await waitFor(() => expect(marked).toHaveBeenCalled());
				marked.mockRestore();
				pause.resolve();
				await waitFor(() => expect(calls).toBe(3));
				await installing;
				// The worker kind's first set is made from `between`, before the apply's discovery publishes `on`.
				await plugins.scripts("worker", context);
				again.resolve();
				expect((await applied).stopped).toBeUndefined();
				expect(plugins.discovery.choices).toBe(on);
				const worker = plugins.current("worker")!.map(({ plugin }) => [plugin.name, plugin.required]);
				expect(worker).toEqual([["a", true]]);
				expect((await marks(plugins)).dirty).toEqual([]);
			} finally {
				plugins.close();
			}
		}
	});

	it("drops a facet a kind's first set, made between two discoveries while the build waited, holds of another copy (Astra)", async () => {
		const quietStep = (kind: string): RolloutStep => ({
			name: kind,
			kinds: [kind],
			reload: async () => ({ hosts: [] }),
		});
		const own = await realpath(await tempRoot());
		const shared = await realpath(await tempRoot());
		const save = await realpath(await tempRoot());
		await writePlugin(own, "a", { "web.ts": "export default 1;" });
		await writePlugin(shared, "a", { "worker.ts": "export default {};" });
		await writePlugin(shared, "b", { "web.ts": "export default 1;" }, { dependencies: {} });
		let calls = 0;
		const [pause, again] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const roots: PluginRoot[] = [
			{ path: own, stack: "owner" },
			{ path: shared, stack: "owner" },
		];
		const { plugins } = await selecting(roots, {
			install: NO_NPM,
			answer: async () => {
				calls++;
				if (calls === 2) await pause.promise;
				else if (calls === 3) await again.promise;
				return new Map();
			},
		});
		try {
			await plugins.scripts("server", context);
			// Own `a` (web only) away while an install's discovery lists the roots: it finds the shared `a` (worker only).
			await rename(join(own, "a"), join(save, "a"));
			const installing = plugins.installDependencies("b", context);
			await waitFor(() => expect(calls).toBe(2));
			await rename(join(save, "a"), join(own, "a"));
			// The apply reads its marks and, at once, its baseline.
			const marked = vi.spyOn(plugins, "state", "get");
			const applied = plugins.apply([quietStep("server"), noHosts, quietStep("web")], context);
			await waitFor(() => expect(marked).toHaveBeenCalled());
			marked.mockRestore();
			pause.resolve();
			await waitFor(() => expect(calls).toBe(3));
			await installing;
			// The worker kind's first set is made from the install's discovery: the shared `a`'s worker facet.
			expect((await plugins.scripts("worker", context))[0]!.plugin.root).toBe(shared);
			again.resolve();
			expect((await applied).stopped).toBeUndefined();
			expect(plugins.current("worker")).toEqual([]);
			expect((await marks(plugins)).dirty).toEqual([]);
		} finally {
			plugins.close();
		}
	});

	it("ships a plugin turned on again after its removal's delivery failed, a discovery between: missing from a made kind's set, it is dirty (Opus)", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		await writePlugin(root, "b", { "worker.ts": itemSource("b", "b1") }, { dependencies: {} });
		const { plugins, state } = await selecting([root], { install: NO_NPM });
		try {
			await plugins.scripts("worker", context);
			state.choices = off("a");
			await plugins.apply([crashing(["worker"])], context);
			expect(namesOf(plugins.current("worker"))).toEqual(["b"]);
			state.choices = new Map();
			// A discovery before the next apply: `a` chosen, its records matching disk.
			await plugins.installDependencies("b", context);
			expect((await marks(plugins)).dirty).toContain("a");
			await plugins.apply([noHosts], context);
			expect(namesOf(plugins.current("worker"))).toEqual(["a", "b"]);
			expect((await marks(plugins)).dirty).toEqual([]);
		} finally {
			plugins.close();
		}
	});

	it("drops an active discovery's late answer when its caller aborts; the next discovery runs and installs meanwhile (Astra)", async () => {
		const root = await tempRoot();
		await itemPlugin(root, "a", "a1");
		const answers: { readonly release: (choices: Map<string, PluginChoice>) => void }[] = [];
		const { plugins } = await selecting([root], {
			answer: () => {
				const held = Promise.withResolvers<Map<string, PluginChoice>>();
				answers.push({ release: held.resolve });
				return held.promise;
			},
		});
		try {
			// The first use's discovery answers at once: later ones are each held in their select.
			const first = plugins.build([], context);
			await waitFor(() => expect(answers).toHaveLength(1));
			answers[0]!.release(new Map());
			await first;
			const controller = new AbortController();
			const left = rejection(plugins.build([], withAbortSignal(controller.signal, context)));
			await waitFor(() => expect(answers).toHaveLength(2));
			const next = plugins.build([], context);
			controller.abort(new Error("left"));
			expect(String(await left)).toContain("left");
			await waitFor(() => expect(answers).toHaveLength(3));
			const nextChoices = off("a");
			answers[2]!.release(nextChoices);
			await next;
			expect(plugins.discovery.choices).toBe(nextChoices);
			answers[1]!.release(new Map());
			await flushed();
			expect(plugins.discovery.choices).toBe(nextChoices);
		} finally {
			plugins.close();
		}
	});

	it("credits the bytes the install's own discovery read, not a later discovery's; a late install of a directory replaced credits nothing there", async () => {
		const npm = await heldNpm();
		const install = npm.install;
		// The package.json edited A to B while npm runs, and a discovery reads B: A's bytes are credited.
		const root = await tempRoot();
		await writePlugin(root, "a", { "worker.ts": "export default {};" }, { dependencies: {} });
		const edited = await selecting([root], { install });
		try {
			await edited.plugins.scripts("worker", context);
			await held(edited.plugins, "a", npm, async () => {
				await writeFile(
					join(root, "a", "package.json"),
					JSON.stringify({ type: "module", dependencies: { x: "1" } }),
				);
				await edited.plugins.build([], context);
			});
			expect((await marks(edited.plugins)).install).toEqual(["a"]);
		} finally {
			edited.plugins.close();
		}
		// A link flipped from one complete copy to another while the install of the first runs: the second's record stays.
		const linked = await realpath(await tempRoot());
		const copies = await realpath(await tempRoot());
		const [one, two] = [join(copies, "one"), join(copies, "two")];
		await writePlugin(copies, "one", { "worker.ts": "export default {};" }, { version: "1.0.0", dependencies: {} });
		await writePlugin(copies, "two", { "worker.ts": "export default {};" }, { version: "2.0.0", dependencies: {} });
		symlinkSync(one, join(linked, "a"));
		const flipped = await selecting([linked], { install });
		try {
			await flipped.plugins.scripts("worker", context);
			await held(flipped.plugins, "a", npm, async () => {
				symlinkSync(two, join(linked, "staged"));
				replaceLink(join(linked, "staged"), join(linked, "a"));
				await flipped.plugins.build([], context);
			});
			await flipped.plugins.apply([noHosts], context);
			expect(await marks(flipped.plugins)).toMatchObject({ install: [], dirty: [] });
			expect(flipped.plugins.current("worker")![0]!.plugin.dir).toBe(two);
			await writeFile(
				join(two, "package.json"),
				JSON.stringify({ type: "module", version: "2.0.1", dependencies: {} }),
			);
			expect((await marks(flipped.plugins)).install).toEqual(["a"]);
		} finally {
			flipped.plugins.close();
		}
	});

	/** A step of `kinds` with no host, whose builds' plugins are recorded in `shipped`. */
	const recorded = (kinds: readonly string[], shipped: string[][] = []): RolloutStep => ({
		name: kinds.join(),
		kinds,
		reload: async (built) => {
			shipped.push([
				...new Set(built.facets.map(({ plugin }) => plugin)),
				...built.removed.map((name) => `-${name}`),
			]);
			return { hosts: [] };
		},
	});
	it("keeps other edits, a new plugin and a deleted one pending at a scoped apply; the next apply ships them", async () => {
		const root = await tempRoot();
		for (const dir of ["a", "b", "d"]) await itemPlugin(root, dir, `${dir}1`);
		const { plugins, state } = await selecting([root]);
		await plugins.scripts("worker", context);
		await itemPlugin(root, "b", "b2");
		await itemPlugin(root, "e", "e1");
		rmSync(join(root, "d"), { recursive: true });
		state.choices = off("a");
		const shipped: string[][] = [];
		await plugins.applyOnly((name) => name === "a", [recorded(["worker"], shipped)], context);
		expect(shipped).toEqual([["-a"]]);
		expect((await marks(plugins)).dirty).toEqual(["b", "d", "e"]);
		await plugins.apply([recorded(["worker"], shipped)], context);
		expect(shipped[1]!.sort()).toEqual(["-d", "b", "e"]);
		expect(namesOf(plugins.current("worker"))).toEqual(["b", "e"]);
		expect((await marks(plugins)).dirty).toEqual([]);
		plugins.close();
	});

	it("makes a kind's first set at a scoped apply's step from every chosen plugin of it, one added since included (the limit)", async () => {
		const root = await tempRoot();
		await writePlugin(root, "s", { "server.ts": "export default {};" });
		const { plugins } = await selecting([root]);
		await plugins.scripts("server", context);
		await itemPlugin(root, "w", "w1");
		await writeFiles(join(root, "s"), { "server.ts": "export default { edited: true };" });
		const shipped: string[][] = [];
		await plugins.applyOnly(
			(name) => name === "s",
			[recorded(["server"], shipped), recorded(["worker"], shipped)],
			context,
		);
		expect(shipped).toEqual([["s"], ["s"]]);
		expect(namesOf(plugins.current("worker"))).toEqual(["w"]);
		expect((await marks(plugins)).dirty).toEqual([]);
		await plugins.apply([recorded(["server"], shipped), recorded(["worker"], shipped)], context);
		expect(shipped.slice(2)).toEqual([[], []]);
		plugins.close();
	});

	it("removes at a scoped apply a removal whose delivery failed: no set holds it, it stays dirty until then", async () => {
		const root = await tempRoot();
		for (const dir of ["a", "b"]) await itemPlugin(root, dir, `${dir}1`);
		const { plugins } = await selecting([root]);
		await plugins.scripts("worker", context);
		rmSync(join(root, "a"), { recursive: true });
		const onlyA = (name: string) => name === "a";
		await plugins.applyOnly(onlyA, [crashing(["worker"])], context);
		expect(namesOf(plugins.current("worker"))).toEqual(["b"]);
		expect((await marks(plugins)).dirty).toEqual(["a"]);
		const shipped: string[][] = [];
		await plugins.applyOnly(onlyA, [recorded(["worker"], shipped)], context);
		expect(shipped).toEqual([["-a"]]);
		expect((await marks(plugins)).dirty).toEqual([]);
		plugins.close();
	});

	it("ships a plugin turned on again after its removal's delivery failed, a scoped apply of another between: by its own scoped apply or a full one", async () => {
		for (const how of ["scoped", "full"] as const) {
			const root = await tempRoot();
			for (const dir of ["a", "b"]) await itemPlugin(root, dir, `${dir}1`);
			const { plugins, state } = await selecting([root]);
			await plugins.scripts("worker", context);
			state.choices = off("a");
			await plugins.applyOnly((name) => name === "a", [crashing(["worker"])], context);
			expect(namesOf(plugins.current("worker"))).toEqual(["b"]);
			state.choices = new Map();
			await itemPlugin(root, "b", "b2");
			await plugins.applyOnly((name) => name === "b", [recorded(["worker"])], context);
			expect((await marks(plugins)).dirty).toEqual(["a"]);
			const steps = [recorded(["worker"])];
			if (how === "scoped") await plugins.applyOnly((name) => name === "a", steps, context);
			else await plugins.apply(steps, context);
			expect(namesOf(plugins.current("worker"))).toEqual(["a", "b"]);
			expect(namesOf(await plugins.scripts("worker", context))).toEqual(["a", "b"]);
			expect((await marks(plugins)).dirty).toEqual([]);
			plugins.close();
		}
	});

	it("keeps dirty a plugin whose facet of a made kind it no longer has while that kind's set still holds it (Astra)", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "a/worker.ts": "not valid", "b/worker.ts": "export default {};" });
		const { plugins } = await selecting([root]);
		try {
			// `a`'s worker build fails: the set holds it, no record of it runs.
			await plugins.scripts("worker", context);
			rmSync(join(root, "a", "worker.ts"));
			await writeFiles(root, { "a/web.ts": "export default 1;" });
			const steps = [recorded(["worker"]), recorded(["web"])];
			// An unrelated scoped apply makes the web kind's first set, with `a`'s new facet.
			await plugins.applyOnly((name) => name === "b", steps, context);
			const dirty = (await marks(plugins)).dirty;
			await plugins.apply(steps, context);
			expect([dirty, namesOf(plugins.current("worker"))]).toEqual([["a"], ["b"]]);
		} finally {
			plugins.close();
		}
	});

	/** A worker host on a real runtime over `plugins`' worker set, and its step: each reload takes the complete set. */
	const liveWorker = async (plugins: Plugins) => {
		const runtime = createPluginRuntime();
		const host = createHost({ onError: () => {} });
		const scripts = await plugins.scripts("worker", context);
		await runtime.load(host, { kind: "worker", scripts, modules: HOST_PACKAGES, core: [] }, context);
		const removed: string[][] = [];
		const step: RolloutStep = {
			name: "worker",
			kinds: ["worker"],
			reload: async (built) => {
				removed.push([...built.removed]);
				const report = await runtime.reload(host, plugins.current("worker")!, context);
				return { hosts: [{ kind: "reloaded", host: "w1", report }] };
			},
		};
		return { runtime, host, step, removed };
	};
	const workerFacet = 'import { defineFacet } from "@earendil-works/chord";\nexport default defineFacet(() => {});';

	it("names a plugin a host took beyond a scoped apply's build: its failed removal stays dirty and is delivered again (Astra)", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "b/worker.ts": workerFacet });
		const { plugins, state } = await selecting([root]);
		const { runtime, host, step, removed } = await liveWorker(plugins);
		try {
			const [onlyA, onlyB] = [(name: string) => name === "a", (name: string) => name === "b"];
			await writeFiles(root, { "a/worker.ts": workerFacet });
			// `a` joins the worker set, but no host takes it.
			await plugins.applyOnly(onlyA, [crashing(["worker"])], context);
			await writeFiles(root, { "b/worker.ts": `${workerFacet}\n` });
			// Only `b` is built; the host reloads the complete set, `a` with it.
			await plugins.applyOnly(onlyB, [step], context);
			expect(runtime.runs(host).has("a")).toBe(true);
			state.choices = off("a");
			// The removal of `a` reaches no host: it still runs on w1.
			await plugins.applyOnly(onlyA, [crashing(["worker"])], context);
			const dirty = (await marks(plugins)).dirty;
			await plugins.applyOnly(onlyA, [step], context);
			expect([dirty, removed.at(-1)]).toEqual([["a"], ["a"]]);
			expect(runtime.runs(host).has("a")).toBe(false);
		} finally {
			await host.close(context);
			plugins.close();
		}
	});

	it("names a plugin a host took though a concurrent discovery superseded its build: excluded, required, another copy (Astra)", async () => {
		const ways = ["excluded", "required", "another copy"] as const;
		for (const way of ways) {
			const own = await realpath(await tempRoot());
			const shared = await realpath(await tempRoot());
			await writePlugin(shared, "b", { "worker.ts": workerFacet }, { dependencies: {} });
			const roots: PluginRoot[] = [
				{ path: own, stack: "owner" },
				{ path: shared, stack: "owner" },
			];
			const { plugins, state } = await selecting(roots, { install: NO_NPM });
			const { runtime, host, step, removed } = await liveWorker(plugins);
			try {
				const onlyA = (name: string) => name === "a";
				await writeFiles(shared, { "a/worker.ts": serving("a", "old") });
				// `a` joins the worker set, but no host takes it.
				await plugins.applyOnly(onlyA, [crashing(["worker"])], context);
				await writeFiles(shared, { "a/worker.ts": serving("a", "new") });
				// While the scoped apply of `a` runs, a discovery drops its new build: the worker step ships no facet of
				// `a`, and its host takes the old one with the complete set.
				const server: RolloutStep = {
					name: "server",
					kinds: ["server"],
					reload: async () => {
						if (way === "excluded") state.choices = off("a");
						else if (way === "required") state.choices = new Map([["a", { kind: "load", required: true }]]);
						else await writeFiles(own, { "a/worker.ts": serving("a", "own") });
						await plugins.installDependencies("b", context);
						return { hosts: [] };
					},
				};
				const pass = await plugins.applyOnly(onlyA, [server, step], context);
				expect([way, reportOf(pass.steps[1]!.hosts).plugins.added]).toEqual([way, ["a"]]);
				expect((await host.get(typeOf("a"), {}, context)).label.value).toBe("old");
				// Its removal reaches no host: w1 still runs it.
				state.choices = off("a");
				await plugins.applyOnly(onlyA, [crashing(["worker"])], context);
				expect(runtime.runs(host).has("a")).toBe(true);
				const dirty = (await marks(plugins)).dirty.filter(onlyA);
				await plugins.applyOnly(onlyA, [step], context);
				expect([way, dirty, removed.at(-1)]).toEqual([way, ["a"], ["a"]]);
			} finally {
				await host.close(context);
				plugins.close();
			}
		}
	});

	it("counts what a step that threw gave its host as possibly running: its own step or plugins.step after the commit (Astra)", async () => {
		const [onlyA, onlyB] = [(name: string) => name === "a", (name: string) => name === "b"];
		/** `b` and a never-taken `a` in the worker set, a worker host, and a step reloading it; then `b` edited. */
		const setUp = async (live: boolean) => {
			const root = await tempRoot();
			await writeFiles(root, { "b/worker.ts": workerFacet });
			const { plugins, state } = await selecting([root]);
			const worker = live ? await liveWorker(plugins) : undefined;
			const host = worker?.host ?? createHost({ onError: () => {} });
			if (worker === undefined) await load(plugins, host, "worker");
			const step = worker?.step ?? plugins.step("worker", host);
			await writeFiles(root, { "a/worker.ts": workerFacet });
			await plugins.applyOnly(onlyA, [crashing(["worker"])], context);
			await writeFiles(root, { "b/worker.ts": `${workerFacet}\n` });
			return { plugins, state, host, step, runtime: worker?.runtime };
		};
		for (const how of ["own step", "plugins.step"] as const) {
			const { plugins, state, host, step, runtime } = await setUp(how === "own step");
			try {
				if (how === "own step") {
					// The host took the complete set, `a` with it, then the step threw.
					const throwing: RolloutStep = {
						...step,
						reload: async (built, ctx) => {
							await step.reload(built, ctx);
							throw new Error("test: step stopped");
						},
					};
					expect((await plugins.applyOnly(onlyB, [throwing], context)).stopped?.step).toBe("worker");
					expect(runtime!.runs(host).has("a")).toBe(true);
				} else {
					// The host's reload is aborted right after its commit (its publication batch).
					const { batch } = host as ChordHost;
					const commit = batch.commit.bind(batch);
					const controller = new AbortController();
					const aborting = withAbortSignal(controller.signal, context);
					const hook = vi.spyOn(batch, "commit").mockImplementation((adopt, ctx) => {
						commit(adopt, ctx);
						if (ctx === aborting) controller.abort();
					});
					try {
						const { stopped } = await plugins.applyOnly(onlyB, [step], aborting);
						expect(stopped?.error).toMatchObject({ details: { committed: { added: ["a"] } } });
					} finally {
						hook.mockRestore();
					}
				}
				state.choices = off("a");
				await plugins.applyOnly(onlyA, [crashing(["worker"])], context);
				// `b`, shipped by the step that threw, stays dirty too: what runs of it is not known.
				const dirty = (await marks(plugins)).dirty.filter(onlyA);
				const retried = await plugins.applyOnly(onlyA, [step], context);
				expect([how, dirty, reportOf(retried.steps[0]!.hosts).plugins.removed]).toEqual([how, ["a"], ["a"]]);
			} finally {
				await host.close(context);
				plugins.close();
			}
		}
	});

	it("pairs a direct reload's report with the scripts it passed, another reload changing the set meanwhile (Astra)", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "b/worker.ts": workerFacet });
		const { plugins } = await selecting([root]);
		const [one, two] = [createHost({ onError: () => {} }), createHost({ onError: () => {} })];
		try {
			await load(plugins, one, "worker");
			await load(plugins, two, "worker");
			await writeFiles(root, { "a/worker.ts": workerFacet });
			await plugins.applyOnly((name) => name === "a", [crashing(["worker"])], context);
			const empty = await plugins.build([], context);
			rmSync(join(root, "a"), { recursive: true });
			const remove = await plugins.build([], context);
			expect(remove.removed).toEqual(["a"]);
			const [first] = await Promise.all([plugins.reload(one, empty, context), plugins.reload(two, remove, context)]);
			expect(first.plugins.added).toEqual(["a"]);
			// `a` runs on `one` now: its removal is still to deliver there.
			expect((await marks(plugins)).dirty).toEqual(["a"]);
		} finally {
			await one.close(context);
			await two.close(context);
			plugins.close();
		}
	});

	it("names a plugin a new host loaded from the current set though no host had taken it: a failed removal stays dirty", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "b/worker.ts": workerFacet });
		const { plugins, state } = await selecting([root]);
		const late = createHost({ onError: () => {} });
		try {
			await plugins.scripts("worker", context);
			const onlyA = (name: string) => name === "a";
			await writeFiles(root, { "a/worker.ts": serving("a", "old") });
			await plugins.applyOnly(onlyA, [crashing(["worker"])], context);
			// A new host loads the current set: `a` with it.
			await load(plugins, late, "worker");
			expect((await late.get(typeOf("a"), {}, context)).label.value).toBe("old");
			state.choices = off("a");
			await plugins.applyOnly(onlyA, [crashing(["worker"])], context);
			expect((await marks(plugins)).dirty).toEqual(["a"]);
			const applied = await plugins.applyOnly(onlyA, [plugins.step("worker", late)], context);
			expect(reportOf(applied.steps[0]!.hosts).plugins.removed).toEqual(["a"]);
		} finally {
			await late.close(context);
			plugins.close();
		}
	});

	it("drops a facet moved to another kind from a live host's set though only a scoped apply of another ran between (Astra)", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "b/worker.ts": workerFacet });
		const { plugins } = await selecting([root]);
		const { runtime, host, step } = await liveWorker(plugins);
		try {
			const onlyB = (name: string) => name === "b";
			await writeFiles(root, { "a/worker.ts": workerFacet });
			await plugins.applyOnly((name) => name === "a", [crashing(["worker"])], context);
			await writeFiles(root, { "b/worker.ts": `${workerFacet}\n` });
			await plugins.applyOnly(onlyB, [step], context);
			expect(runtime.runs(host).has("a")).toBe(true);
			// `a` moves from worker to web; a scoped apply of `b` makes the web kind's first set.
			rmSync(join(root, "a", "worker.ts"));
			await writeFiles(root, { "a/web.ts": "export default 1;" });
			const steps = [step, recorded(["web"])];
			await plugins.applyOnly(onlyB, steps, context);
			const dirty = (await marks(plugins)).dirty;
			await plugins.apply(steps, context);
			expect([dirty, runtime.runs(host).has("a"), namesOf(plugins.current("worker"))]).toEqual([
				["a"],
				false,
				["b"],
			]);
		} finally {
			await host.close(context);
			plugins.close();
		}
	});

	it("replaces a name another root wins now only at a scoped apply taking it; until then the old code runs, dirty", async () => {
		const first = await realpath(await tempRoot());
		const second = await realpath(await tempRoot());
		await itemPlugin(first, "x", "first");
		await itemPlugin(second, "x", "second");
		await itemPlugin(first, "y", "y1");
		// A Pi's own root over the shared one, as Pi Roam stacks them: the own `x` goes, the shared one wins.
		const { plugins } = await selecting([
			{ path: first, stack: "owner" },
			{ path: second, stack: "owner" },
		]);
		await plugins.scripts("worker", context);
		rmSync(join(first, "x"), { recursive: true });
		const dirOfX = () => plugins.current("worker")!.find(({ plugin }) => plugin.name === "x")!.plugin.dir;
		await plugins.applyOnly((name) => name === "y", [recorded(["worker"])], context);
		expect(dirOfX()).toBe(join(first, "x"));
		expect((await marks(plugins)).dirty).toEqual(["x"]);
		await plugins.applyOnly((name) => name === "x", [recorded(["worker"])], context);
		expect(dirOfX()).toBe(join(second, "x"));
		expect((await marks(plugins)).dirty).toEqual([]);
		plugins.close();
	});

	it("queues a scoped apply with the applies: after the one in flight, before the next", async () => {
		const root = await tempRoot();
		for (const dir of ["a", "b"]) await itemPlugin(root, dir, `${dir}1`);
		const { plugins } = await selecting([root]);
		await plugins.scripts("worker", context);
		const order: string[] = [];
		const held = Promise.withResolvers<void>();
		const holding = Promise.withResolvers<void>();
		const step = (name: string, wait?: Promise<void>): RolloutStep => ({
			name,
			kinds: ["worker"],
			reload: async () => {
				order.push(`${name} start`);
				holding.resolve();
				await wait;
				order.push(`${name} end`);
				return { hosts: [] };
			},
		});
		const first = plugins.apply([step("first", held.promise)], context);
		await holding.promise;
		const scoped = plugins.applyOnly((name) => name === "a", [step("scoped")], context);
		const last = plugins.apply([step("last")], context);
		await flushed();
		held.resolve();
		await Promise.all([first, scoped, last]);
		expect(order).toEqual(["first start", "first end", "scoped start", "scoped end", "last start", "last end"]);
		plugins.close();
	});
});
