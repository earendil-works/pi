// The base's one apply path (`src/applying.ts`), over a stand-in of Chord's apply that runs the steps it is given in
// order and stops at an aborted context, as Chord's does: each apply is recorded with the next number, its hosts'
// outcomes as lines, its `restartNeeded` its one comparison of the base files' code (the page step's, else one made
// after a rollout that stopped before it), the records in rollout order though an earlier apply still compares when a
// later one ends; the server's and the page's steps' reports taken as those hosts' complete failures (a worker's
// never edited here; the same lists again publish nothing), the page's step's record listing the load failures the
// owner's pages reported but those of the plugins it published anew, and the plugins it published anew told to the
// errors pages hit; a requester aborted before the rollout's first step builds nothing and records nothing; the
// rollout of one aborted during it runs to its end under the server's
// own context, is recorded and answered (`PluginChanges` ends only the requester's wait); the server's close ends
// it; an apply in flight says what it waits on (a rollout step), told every minute, and nothing once it ended; an apply whose base scan hangs rolls out at the
// scan's deadline with that base not compared, and the next apply compares it; on Chord's real apply and web surface,
// applies roll out while the page's build runs past its deadline, the page's host failed without waiting for that build
// and its plugins dirty, and the first apply after the build ended publishes them; and the page's step publishes
// nothing while a file the page's base read has code a restart would load (its host failed with "restart first" and
// those files, the set served unchanged, its plugins dirty), while a change of another base holds it nothing. The
// deadlines pass when a case says.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { promisify } from "node:util";
import { type Context, BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/chord/context";
import {
	type AppliedChanges,
	type Built,
	createPlugins,
	type PluginScript,
	type RolloutHost,
	type RolloutStep,
} from "@earendil-works/chord/plugins";
import { type SurfaceBuilt, type WebSurface, webSurface } from "@earendil-works/chord/surfaces";
import {
	type ApplyRecord,
	type ApplyScope,
	createHost,
	epochNow,
	type HostFailures,
	type PiRoamPrincipal,
	type ReloadReport,
	Server,
	until,
	WebScripts,
} from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import type { InstallsLeft } from "../src/accepted-installs.ts";
import { ApplyRecords } from "../src/apply-records.ts";
import { Applying, PAGE_BASE_CHANGED } from "../src/applying.ts";
import { BASE_RECORD_MS, BaseRecords, type BaseRecordsOptions, type Bases, INSTALLED_BASES } from "../src/base-code.ts";
import { ObservedPlugins } from "../src/observed-plugins.ts";
import { PluginFailures } from "../src/plugin-failures.ts";
import { PluginSelection } from "../src/plugin-selection.ts";
import { SelectionHook, type SelectionInputs } from "../src/selection-hook.ts";
import { recording } from "./observer.ts";

/** The manifest of the test's plugin `p`. */
const P_MANIFEST = JSON.stringify({ name: "p", version: "1.0.0", title: "P", description: "The test's plugin." });

import { deadlines, eventually } from "./until.ts";

/** The origin of a plugin of the sources' root: none is configured here. */
const NO_SOURCES_ROOT = (): never => assert.fail("no root here gives its plugins' origins one by one");

/** A reload report with `changed` reloaded and `failed` failing. */
const report = (changed: readonly string[], failed: readonly string[] = []) => ({
	plugins: { added: [], changed: [...changed], removed: [] },
	failed: failed.map((plugin) => ({ plugin, error: new Error(`${plugin}.tsx:1:2: broken`) })),
	objects: [],
});

/** A step whose one host `host` reloads with `reloaded`'s report, after `gate` when given. */
function step(name: string, host: string, reloaded: ReturnType<typeof report>, gate?: Promise<void>): RolloutStep {
	return {
		name,
		kinds: [name],
		reload: async () => {
			await gate;
			return { hosts: [{ kind: "reloaded", host, report: reloaded } satisfies RolloutHost] };
		},
	};
}

/** Chord's list of base files that differ: its comparison (`changedBaseNow`) keeps `app.ts`, whose code changed. */
const CHORD_NAMED = ["/p4/src/app.ts", "/p4/src/comment-only.ts"];

/** What the fake rollout ships: nothing built, nothing removed. */
const NOTHING_BUILT: Built = { facets: [], plugins: {}, removed: [] };

/** No install left marked: what Apply's acceptance answers here but where a case says otherwise. */
const NONE_LEFT: InstallsLeft = { waiting: [], restart: [] };

/** What the counting acceptance leaves marked (`chordApply`'s `accepts`): the record keeps it. */
const LEFT: InstallsLeft = { waiting: [ids.pluginPath("waits")], restart: [ids.pluginPath("native")] };

/**
 * Chord's apply as far as the path relies on it: one rollout at a time in call order, its turn, then each step in
 * order, stopping at an aborted context, or
 * after the server's step for an apply `stops` names (a rollout that stopped); and the base files' comparison
 * (`changedBaseNow`: `app.ts` alone changed its code), each call after `compared(call)` when given.
 */
function chordApply(
	turn: Promise<void>,
	more: { readonly stops?: (apply: number) => boolean; readonly compared?: (call: number) => Promise<void> } = {},
) {
	const ran: string[] = [];
	let applies = 0;
	/** The last rollout called: the next starts once it ended. */
	let rolling: Promise<unknown> = Promise.resolve();
	const chord = {
		ran,
		/** How many comparisons were asked so far. */
		compares: 0,
		/** How many times installs were accepted (the apply path's `acceptInstalls`). */
		accepts: 0,
		/** Every kind has its set: no step makes a first one. */
		current: (_kind: string): readonly PluginScript[] | undefined => [],
		changedBaseNow: async () => {
			const call = chord.compares++;
			await more.compared?.(call);
			return ["/p4/src/app.ts"];
		},
		apply: (steps: readonly RolloutStep[], ctx: Context): Promise<AppliedChanges> => {
			const call = applies++;
			const before = rolling;
			const rolled = (async (): Promise<AppliedChanges> => {
				await before;
				await turn;
				const done: AppliedChanges["steps"][number][] = [];
				for (const each of steps) {
					ctx.abortSignal?.throwIfAborted();
					ran.push(each.name);
					done.push({ name: each.name, hosts: (await each.reload(NOTHING_BUILT, ctx)).hosts });
					if (more.stops?.(call) === true) {
						const stopped = { step: each.name, error: new Error("the rollout stopped") };
						return { steps: done, stopped, restartNeeded: CHORD_NAMED };
					}
				}
				return { steps: done, stopped: undefined, restartNeeded: CHORD_NAMED };
			})();
			rolling = rolled.catch(() => {});
			return rolled;
		},
		/** The names a targeted apply took, each in a set of its Chord names as asked: what it would build. */
		taken: [] as ((name: string) => boolean)[],
		applyOnly: (which: (name: string) => boolean, steps: readonly RolloutStep[], ctx: Context) => {
			chord.taken.push(which);
			return chord.apply(steps, ctx);
		},
	};
	return chord;
}

let dataDir: string;
let records: ApplyRecords;
let failures: PluginFailures;
/** The errors pages hit, as the apply path tells them: each page step's plugins published anew. */
let pageErrors: { readonly steps: ReloadReport["plugins"][]; published(plugins: ReloadReport["plugins"]): void };
let own: ReturnType<typeof withCancel>;

beforeEach(async () => {
	dataDir = await mkdtemp(join(tmpdir(), "pi-roam-applying-"));
	await mkdir(join(dataDir, "server"));
	records = await ApplyRecords.open(dataDir, (error) => assert.fail(String(error)));
	failures = new PluginFailures();
	pageErrors = { steps: [], published: (plugins) => pageErrors.steps.push(plugins) };
	own = withCancel(context);
	told = [];
});

afterEach(async () => {
	await records.written();
	await rm(dataDir, { recursive: true, force: true });
});

/** The path over `chord` and `bases`, its workers step waiting for `workers` when given. */
function applying(
	chord: ReturnType<typeof chordApply>,
	workers?: Promise<void>,
	bases: Bases = INSTALLED_BASES,
): Applying {
	return new Applying(
		{
			plugins: chord,
			bases,
			steps: () => ({
				server: step("server", "server", report(["a"])),
				workers: step("workers", "s1", report([]), workers),
				web: step("web", "web", report([], ["c"])),
			}),
			records,
			failures,
			pageErrors,
			prepare: async () => {},
			acceptInstalls: async () => {
				chord.accepts += 1;
				return LEFT;
			},
			delivered: () => {},
			onWaiting: (waiting) => told.push(waiting.on),
		},
		own.context,
	);
}

/** A directory under the case's data directory with the bases' entries: `server.ts`, `worker.ts`, `main.ts` (the page's). */
async function baseFiles(): Promise<string> {
	const dir = join(dataDir, "bases");
	await mkdir(dir);
	for (const name of ["server.ts", "worker.ts", "main.ts"])
		await writeFile(join(dir, name), "export const value = 1;\n");
	return dir;
}

/**
 * The bases' records over `dir`'s entries and `page`, adding nothing to a plugins component (its watcher would read a
 * pipe a case left): `recorded` names each Node base recorded.
 */
function baseRecords(dir: string, page: BaseRecordsOptions["page"]) {
	const recorded = new Set<"server" | "worker">();
	const bases = new BaseRecords(
		{
			plugins: {
				watchBase: async (inputs) => {
					for (const base of ["server", "worker"] as const)
						if (inputs.has(join(dir, `${base}.ts`))) recorded.add(base);
				},
			},
			page,
			bootstrap: join(dir, "server.ts"),
			worker: { entry: join(dir, "worker.ts"), execArgv: [] },
			loadedAt: epochNow(),
			report: () => {},
		},
		own.context,
	);
	return { bases, recorded };
}

/** The observed component over `dir`'s `plugins` root, its folders judged as someone's own by the selection's hook. */
function observedWeb(dir: string): ObservedPlugins {
	const selection = new PluginSelection(
		[{ path: join(dir, "plugins"), origin: "yours", required: false, layer: undefined, installed: false }],
		NO_SOURCES_ROOT,
		"9.9.9",
	);
	const hook = new SelectionHook(selection, NOTHING_SWITCHED);
	return new ObservedPlugins(webPlugins(dir, hook), failures, hook);
}

/** No switch set: every plugin on by its default. */
const NOTHING_SWITCHED: SelectionInputs = {
	denied: new Map(),
	file: { off: new Map(), on: new Map() },
	switches: new Map(),
};

/** Chord's plugins component over `dir`'s `plugins` root, building the page's web scripts, `hook` choosing. */
function webPlugins(dir: string, hook: SelectionHook) {
	return createPlugins(
		{
			roots: [{ path: join(dir, "plugins"), required: false }],
			select: hook.select,
			kinds: { web: { platform: "browser", hostPackages: [] } },
			onError: () => {},
		},
		own.context,
	);
}

/**
 * What `web` serves the pages, as a page holds it (its `WebScripts`, on a host of the test's own): `digest()`, the
 * digest of plugin `p`'s script now; `close`, the host's.
 */
async function servedBy(web: WebSurface<PiRoamPrincipal>) {
	const host = createHost<PiRoamPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
	await host.load([{ name: "chord.web", facet: web.facet }], context);
	return {
		digest: async (): Promise<string | undefined> => {
			const scripts = await host.get(WebScripts, {}, context);
			const state = scripts.scripts.value;
			scripts.release();
			return state.kind === "built" ? state.set.plugins.find(({ name }) => name === "p")?.digest : undefined;
		},
		close: () => host.close(context),
	};
}

/** What the path told it waits on, each minute an apply went on. */
let told: string[] = [];

describe("the one apply path", () => {
	it("says what an apply in flight waits on, now and every minute it goes on, and nothing once it ended", async (t) => {
		t.mock.timers.enable({ apis: ["setInterval"] });
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		const path = applying(chordApply(Promise.resolve()), held);
		const applied = path.apply(context);
		await eventually(
			() => path.waiting?.on,
			(on) => on === "rollout: workers",
		);
		t.mock.timers.tick(60_000);
		assert.deepEqual(told, ["rollout: workers"]);
		release();
		await applied;
		assert.equal(path.waiting, undefined);
		t.mock.timers.tick(60_000);
		assert.deepEqual(told, ["rollout: workers"]);
	});

	it("records each apply with the next number, its hosts' failures as lines, the base steps' reports as their hosts' failures", async () => {
		failures.serverStarted({ failed: [{ plugin: "a", error: new Error("a: broken") }] });
		const path = applying(chordApply(Promise.resolve()));
		const first = await path.apply(context);
		assert.equal(first.record.seq, 1);
		assert.deepEqual(first.record.steps, [
			{ name: "server", hosts: [{ kind: "reloaded", host: "server", failed: [] }] },
			{ name: "workers", hosts: [{ kind: "reloaded", host: "s1", failed: [] }] },
			{
				name: "web",
				hosts: [{ kind: "reloaded", host: "web", failed: [{ plugin: "c", lines: ["c.tsx:1:2: broken"] }] }],
			},
		]);
		assert.deepEqual(first.record.restartNeeded, ["/p4/src/app.ts"]);
		assert.deepEqual(first.record.comparison, { kind: "compared" });
		// The rollout as Chord gave it, beside the record.
		assert.deepEqual(first.restartNeeded, ["/p4/src/app.ts"]);
		assert.deepEqual(failures.followed.value, [
			{ host: { kind: "server" }, failed: [] },
			{ host: { kind: "web" }, failed: [{ plugin: "c", lines: ["c.tsx:1:2: broken"] }] },
		]);
		assert.equal(records.followed.value, first.record);
		assert.equal((await path.apply(context)).record.seq, 2);
	});

	it("takes each base step's report as its host's complete failures, and edits no worker's", async () => {
		failures.serverStarted({ failed: [{ plugin: "b", error: new Error("b: broken") }] });
		failures.webStarted([], [{ plugin: ids.pluginPath("c"), lines: ["c.tsx:1:2: broken"] }]);
		failures.worker(ids.session("s9"), {
			kind: "ready",
			incarnation: 1,
			report: { failed: [{ plugin: "b", error: new Error("b: broken") }] },
		});
		// The server's report lists none (`b` no longer failing there); the page's lists `c` again.
		await applying(chordApply(Promise.resolve())).apply(context);
		assert.deepEqual(
			failures.followed.value.map(({ host, failed }) => ({ host, plugins: failed.map(({ plugin }) => plugin) })),
			[
				{ host: { kind: "server" }, plugins: [] },
				{ host: { kind: "web" }, plugins: ["c"] },
				{ host: { kind: "session", session: "s9" }, plugins: ["b"] },
			],
		);
	});

	it("keeps the failure of a worker that started during the rollout with the shipped bytes and failed them", async () => {
		const workers = Promise.withResolvers<void>();
		const chord = chordApply(Promise.resolve());
		const applied = applying(chord, workers.promise).apply(context);
		await eventually(
			() => chord.ran,
			(ran) => ran.includes("workers"),
		);
		// The workers step has taken its list; a session opened now starts with the new `b`, which throws there.
		failures.worker(ids.session("s2"), {
			kind: "ready",
			incarnation: 1,
			report: { failed: [{ plugin: "b", error: new Error("b: setup threw") }] },
		});
		workers.resolve();
		await applied;
		assert.deepEqual(failures.followed.value, [
			{ host: { kind: "server" }, failed: [] },
			{ host: { kind: "web" }, failed: [{ plugin: "c", lines: ["c.tsx:1:2: broken"] }] },
			{ host: { kind: "session", session: "s2" }, failed: [{ plugin: "b", lines: ["b: setup threw"] }] },
		]);
	});

	it("takes base reports from the base steps alone: a worker of a session named server reports to its own entry", async () => {
		failures.serverStarted({ failed: [{ plugin: "a", error: new Error("a: broken") }] });
		const path = new Applying(
			{
				plugins: chordApply(Promise.resolve()),
				bases: INSTALLED_BASES,
				steps: () => ({
					server: step("server", "server", report([], ["a"])),
					// The runner's step names its hosts by session id: `server` here is a session.
					workers: step("workers", "server", report(["a"])),
					web: step("web", "web", report([])),
				}),
				records,
				failures,
				pageErrors,
				prepare: async () => {},
				acceptInstalls: async () => NONE_LEFT,
				delivered: () => {},
				onWaiting: () => {},
			},
			own.context,
		);
		await path.apply(context);
		assert.deepEqual(failures.followed.value, [
			{ host: { kind: "server" }, failed: [{ plugin: "a", lines: ["a.tsx:1:2: broken"] }] },
			{ host: { kind: "web" }, failed: [] },
		]);
	});

	it("takes the page's step's report into the page's entry", async () => {
		failures.webStarted([], [{ plugin: ids.pluginPath("c"), lines: ["c.tsx:1:2: broken"] }]);
		const path = new Applying(
			{
				plugins: chordApply(Promise.resolve()),
				bases: INSTALLED_BASES,
				steps: () => ({
					server: step("server", "server", report([])),
					workers: step("workers", "s1", report([])),
					web: step("web", "web", report(["c"])),
				}),
				records,
				failures,
				pageErrors,
				prepare: async () => {},
				acceptInstalls: async () => NONE_LEFT,
				delivered: () => {},
				onWaiting: () => {},
			},
			own.context,
		);
		await path.apply(context);
		assert.deepEqual(failures.followed.value, [
			{ host: { kind: "server" }, failed: [] },
			{ host: { kind: "web" }, failed: [] },
		]);
	});

	it("lists the load failures the owner's pages reported in the page's step, dropping those of the plugins it published", async () => {
		failures.webStarted(["d", "e"], []);
		failures.pageFailed([
			{ plugin: ids.pluginPath("d"), lines: ["failed to load in a page: d is broken"] },
			{ plugin: ids.pluginPath("e"), lines: ["failed to load in a page: e is broken"] },
		]);
		const path = new Applying(
			{
				plugins: chordApply(Promise.resolve()),
				bases: INSTALLED_BASES,
				steps: () => ({
					server: step("server", "server", report([])),
					workers: step("workers", "s1", report([])),
					// `e` published anew: the pages load its new script and report it again if it fails.
					web: step("web", "web", report(["e"], ["c"])),
				}),
				records,
				failures,
				pageErrors,
				prepare: async () => {},
				acceptInstalls: async () => NONE_LEFT,
				delivered: () => {},
				onWaiting: () => {},
			},
			own.context,
		);
		const { record } = await path.apply(context);
		assert.deepEqual(record.steps.at(-1), {
			name: "web",
			hosts: [
				{
					kind: "reloaded",
					host: "web",
					failed: [
						{ plugin: "c", lines: ["c.tsx:1:2: broken"] },
						{ plugin: "d", lines: ["failed to load in a page: d is broken"] },
					],
				},
			],
		});
		assert.deepEqual(
			failures.followed.value.map(({ host, failed }) => ({ host, plugins: failed.map(({ plugin }) => plugin) })),
			[
				{ host: { kind: "server" }, plugins: [] },
				{ host: { kind: "web" }, plugins: ["c", "d"] },
			],
		);
	});

	it("tells the errors pages hit the plugins the page's step published anew, and only the page's step", async () => {
		await applying(chordApply(Promise.resolve())).apply(context);
		// The server's step reloaded `a`, the page's published `c`'s failed build only: nothing published anew.
		assert.deepEqual(pageErrors.steps, [{ added: [], changed: [], removed: [] }]);
		const path = new Applying(
			{
				plugins: chordApply(Promise.resolve()),
				bases: INSTALLED_BASES,
				steps: () => ({
					server: step("server", "server", report(["a"])),
					workers: step("workers", "s1", report(["a"])),
					web: step("web", "web", report(["e"])),
				}),
				records,
				failures,
				pageErrors,
				prepare: async () => {},
				acceptInstalls: async () => NONE_LEFT,
				delivered: () => {},
				onWaiting: () => {},
			},
			own.context,
		);
		await path.apply(context);
		assert.deepEqual(pageErrors.steps.at(-1), { added: [], changed: ["e"], removed: [] });
	});

	it("records the comparison it made, not Chord's list: once in the page step, once after a rollout that stopped before it", async () => {
		const chord = chordApply(Promise.resolve(), { stops: (apply) => apply === 1 });
		const path = applying(chord);
		const published = await path.apply(context);
		assert.equal(chord.compares, 1, "the page step's comparison, the record's too");
		assert.deepEqual(published.record.restartNeeded, ["/p4/src/app.ts"]);
		const stopped = await path.apply(context);
		assert.equal(chord.compares, 2, "compared once the stopped rollout ended");
		assert.deepEqual(stopped.record.restartNeeded, ["/p4/src/app.ts"]);
	});

	// An apply whose rollout stopped compares after it, while the next apply rolls out: that one recorded first, and
	// the earlier one recorded last, with a higher number, its record the last one shown.
	it("records in rollout order: a later apply waits for the record of one still comparing after its rollout", async () => {
		const held = Promise.withResolvers<void>();
		const chord = chordApply(Promise.resolve(), {
			stops: (apply) => apply === 0,
			compared: (call) => (call === 0 ? held.promise : Promise.resolve()),
		});
		const path = applying(chord);
		const earlier = path.apply(context);
		await eventually(
			() => chord.compares,
			(compares) => compares === 1,
		);
		const later = path.apply(context);
		await eventually(
			() => chord.compares,
			(compares) => compares === 2,
		);
		assert.deepEqual(chord.ran, ["server", "server", "workers", "web"]);
		const recordedYet = records.followed.value;
		assert.equal(recordedYet, null, "the later apply waits for the earlier one's record");
		held.resolve();
		const [first, second] = await Promise.all([earlier, later]);
		assert.deepEqual([first.record.seq, second.record.seq], [1, 2]);
		assert.equal(records.followed.value?.seq, 2);
	});

	// An apply cancelled before its rollout ended its turn at once, so the one after it recorded before an earlier one
	// still comparing.
	it("records in rollout order across an apply cancelled before its rollout", async () => {
		const held = Promise.withResolvers<void>();
		const chord = chordApply(Promise.resolve(), {
			stops: (apply) => apply === 0,
			compared: (call) => (call === 0 ? held.promise : Promise.resolve()),
		});
		const path = applying(chord);
		const first = path.apply(context);
		await eventually(
			() => chord.compares,
			(compares) => compares === 1,
		);
		const gone = withCancel(context);
		gone.cancel(new Error("the requester left"));
		const cancelled = path.apply(gone.context);
		await assert.rejects(cancelled, /the requester left/);
		const third = path.apply(context);
		await eventually(
			() => chord.compares,
			(compares) => compares === 2,
		);
		const recordedYet = records.followed.value;
		assert.equal(recordedYet, null, "the third apply waits for the first one's record");
		held.resolve();
		const [one, three] = await Promise.all([first, third]);
		assert.deepEqual([one.record.seq, three.record.seq], [1, 2]);
		assert.equal(records.followed.value?.seq, 2);
	});

	it("lists in each record the load failures its own publication left, not a later one's", async () => {
		failures.webStarted(["p"], []);
		failures.pageFailed([{ plugin: ids.pluginPath("p"), lines: ["failed to load in a page: p is broken"] }]);
		const held = Promise.withResolvers<void>();
		const chord = chordApply(Promise.resolve(), {
			stops: (apply) => apply === 0,
			compared: (call) => (call === 0 ? held.promise : Promise.resolve()),
		});
		// The third apply publishes another script of `p`, which drops its load failure.
		const webs = [report([]), report([]), report(["p"])];
		const path = new Applying(
			{
				plugins: chord,
				bases: INSTALLED_BASES,
				steps: () => ({
					server: step("server", "server", report([])),
					workers: step("workers", "s1", report([])),
					web: step("web", "web", webs.shift()!),
				}),
				records,
				failures,
				pageErrors,
				prepare: async () => {},
				acceptInstalls: async () => NONE_LEFT,
				delivered: () => {},
				onWaiting: () => {},
			},
			own.context,
		);
		const first = path.apply(context);
		await eventually(
			() => chord.compares,
			(compares) => compares === 1,
		);
		const second = path.apply(context);
		const third = path.apply(context);
		await eventually(
			() => chord.compares,
			(compares) => compares === 3,
		);
		held.resolve();
		const [, two, three] = await Promise.all([first, second, third]);
		const webLines = (record: ApplyRecord) => {
			const host = record.steps.at(-1)?.hosts[0];
			return host?.kind === "reloaded" ? host.failed.map(({ plugin }) => plugin) : [];
		};
		assert.deepEqual(webLines(two.record), ["p"]);
		assert.deepEqual(webLines(three.record), []);
	});

	it("publishes no failures for an apply whose base steps report the lists their hosts have", async () => {
		const path = applying(chordApply(Promise.resolve()));
		await path.apply(context);
		const observer = recording<HostFailures[]>();
		await failures.followed.attach(observer, context);
		await path.apply(context);
		assert.deepEqual(observer.values, []);
		assert.deepEqual(
			failures.followed.value.map(({ host, failed }) => ({ host, plugins: failed.map(({ plugin }) => plugin) })),
			[
				{ host: { kind: "server" }, plugins: [] },
				{ host: { kind: "web" }, plugins: ["c"] },
			],
		);
	});

	it("builds and records nothing for a requester gone before the rollout's first step", async () => {
		const turn = Promise.withResolvers<void>();
		const chord = chordApply(turn.promise);
		const requester = withCancel(context);
		const applied = applying(chord).apply(requester.context);
		requester.cancel(new Error("the requester left"));
		turn.resolve();
		await assert.rejects(applied, /the requester left/);
		await new Promise((resolve) => setImmediate(resolve));
		assert.deepEqual(chord.ran, []);
		assert.equal(records.followed.value, null);
	});

	it("runs the rollout of a requester gone during it on to its end, records it and answers it", async () => {
		const workers = Promise.withResolvers<void>();
		const chord = chordApply(Promise.resolve());
		const requester = withCancel(context);
		const applied = applying(chord, workers.promise).apply(requester.context);
		// The server's step ran; the workers' waits for a slow worker.
		await eventually(
			() => chord.ran,
			(ran) => ran.includes("workers"),
		);
		requester.cancel(new Error("the control object restarted"));
		workers.resolve();
		const { record } = await applied;
		assert.deepEqual(chord.ran, ["server", "workers", "web"]);
		assert.equal(record.steps.length, 3);
		assert.equal(records.followed.value, record);
	});

	it("rolls out an apply whose base scan hangs, at the scan's deadline, the base not compared; the next compares it", async (t) => {
		const armed = deadlines(t);
		// The server's entry is a pipe nobody writes to: its scan in the base child blocks for good.
		const dir = await baseFiles();
		const server = join(dir, "server.ts");
		await rm(server);
		await promisify(execFile)("mkfifo", [server]);
		const built = async (): Promise<SurfaceBuilt> => ({ kind: "built", base: "hash", inputs: new Map() });
		const { bases, recorded } = baseRecords(dir, { entry: join(dir, "main.ts"), build: built });
		const chord = chordApply(Promise.resolve());
		const path = applying(chord, undefined, bases);
		const applied = path.apply(context);
		await eventually(
			() => recorded,
			(bases) => bases.has("worker"),
		);
		for (const deadline of armed) deadline.pass();
		const first = await applied;
		assert.deepEqual(chord.ran, ["server", "workers", "web"]);
		assert.deepEqual(first.record.comparison, {
			kind: "not_compared",
			failed: [{ base: "server", error: `the scan took longer than ${BASE_RECORD_MS / 1000} s` }],
		});
		await rm(server);
		await writeFile(server, "export const value = 1;\n");
		assert.deepEqual((await path.apply(context)).record.comparison, { kind: "compared" });
	});

	// Astra, review round 1: the page's step waited for the same overdue build, holding every apply queued behind it.
	it("rolls out applies while the page's build runs past its deadline: its host failed, its plugins dirty until a later apply publishes them", async (t) => {
		const armed = deadlines(t);
		// The page's entry reads a pipe: the surface's build waits in its base child until the case writes it.
		const dir = await baseFiles();
		await writeFile(join(dir, "main.ts"), 'import "./held.ts";\n');
		await promisify(execFile)("mkfifo", [join(dir, "held.ts")]);
		await mkdir(join(dir, "plugins", "p"), { recursive: true });
		await writeFile(join(dir, "plugins", "p", "package.json"), JSON.stringify({ type: "module" }));
		await writeFile(join(dir, "plugins", "p", "plugin.json"), P_MANIFEST);
		await writeFile(join(dir, "plugins", "p", "web.ts"), "export default { v: 1 };\n");
		const plugins = observedWeb(dir);
		const web = webSurface({ plugins, entry: join(dir, "main.ts"), routes: false }, own.context);
		try {
			const { bases } = baseRecords(dir, { entry: join(dir, "main.ts"), build: () => web.build() });
			const idle = (name: string): RolloutStep => ({ name, kinds: [], reload: async () => ({ hosts: [] }) });
			const path = new Applying(
				{
					plugins,
					bases,
					steps: () => ({ server: idle("server"), workers: idle("workers"), web: web.step("web") }),
					records,
					failures,
					pageErrors,
					prepare: async () => {},
					acceptInstalls: async () => NONE_LEFT,
					delivered: () => {},
					onWaiting: () => {},
				},
				own.context,
			);
			// The build under way takes the kind's first set; an edit of its plugin since makes it dirty.
			bases.record();
			await plugins.scripts("web", context);
			await writeFile(join(dir, "plugins", "p", "web.ts"), "export default { v: 2 };\n");
			await until(plugins.state, ({ dirty }) => dirty.includes("p"), within("p dirty", context));
			const both = Promise.all([path.apply(context), path.apply(context)]);
			armed[0]!.pass();
			const late = `the page's base build took longer than ${BASE_RECORD_MS / 1000} s`;
			for (const { comparison, record } of await both) {
				assert.deepEqual(comparison, { kind: "not_compared", failed: [{ base: "web", error: late }] });
				assert.deepEqual(record.steps.at(-1), {
					name: "web",
					hosts: [{ kind: "failed", host: "web", lines: [late] }],
				});
			}
			assert.deepEqual(plugins.state.value.dirty, ["p"]);
			await writeFile(join(dir, "held.ts"), "export {};\n");
			assert.equal((await web.build()).kind, "built");
			await eventually(
				() => bases.pageLate(),
				(why) => why === undefined,
			);
			const published = await path.apply(context);
			assert.deepEqual(published.comparison, { kind: "compared" });
			assert.equal(published.record.steps.at(-1)?.hosts[0]?.kind, "reloaded");
			assert.deepEqual(plugins.state.value.dirty, []);
		} finally {
			web.close();
			plugins.close();
		}
	});

	it("publishes nothing on the page while a file its base read has code a restart would load: its host failed, its plugins dirty", async () => {
		const dir = await baseFiles();
		// The page's base reads `api.ts`, as Pi Roam's reads `/v1`, which its plugin scripts call into.
		const main = join(dir, "main.ts");
		const api = join(dir, "api.ts");
		await writeFile(main, 'import { api } from "./api.ts";\nconsole.log(api);\n');
		await writeFile(api, "export const api = 1;\n");
		await mkdir(join(dir, "plugins", "p"), { recursive: true });
		await writeFile(join(dir, "plugins", "p", "package.json"), JSON.stringify({ type: "module" }));
		await writeFile(join(dir, "plugins", "p", "plugin.json"), P_MANIFEST);
		await writeFile(join(dir, "plugins", "p", "web.ts"), "export default { v: 1 };\n");
		const plugins = observedWeb(dir);
		const web = webSurface<PiRoamPrincipal>({ plugins, entry: main, routes: false }, own.context);
		const served = await servedBy(web);
		try {
			const bases = new BaseRecords(
				{
					plugins,
					page: { entry: main, build: () => web.build() },
					bootstrap: join(dir, "server.ts"),
					worker: { entry: join(dir, "worker.ts"), execArgv: [] },
					loadedAt: epochNow(),
					report: () => {},
				},
				own.context,
			);
			const idle = (name: string): RolloutStep => ({ name, kinds: [], reload: async () => ({ hosts: [] }) });
			const path = new Applying(
				{
					plugins,
					bases,
					steps: () => ({ server: idle("server"), workers: idle("workers"), web: web.step("web") }),
					records,
					failures,
					pageErrors,
					prepare: async () => {},
					acceptInstalls: async () => NONE_LEFT,
					delivered: () => {},
					onWaiting: () => {},
				},
				own.context,
			);
			assert.equal((await path.apply(context)).record.steps.at(-1)?.hosts[0]?.kind, "reloaded");
			const first = await served.digest();
			assert.notEqual(first, undefined, "p is served");
			// The page's base code and its plugin both change: the plugin's new script may call the new `api`.
			await writeFile(api, "export const api = 2;\n");
			await writeFile(join(dir, "plugins", "p", "web.ts"), "export default { v: 2 };\n");
			await until(plugins.state, ({ dirty }) => dirty.includes("p"), within("p dirty", context));
			const held = await path.apply(context);
			assert.deepEqual(held.record.restartNeeded, [await realpath(api)]);
			assert.deepEqual(held.record.steps.at(-1), {
				name: "web",
				hosts: [{ kind: "failed", host: "web", lines: [PAGE_BASE_CHANGED, await realpath(api)] }],
			});
			assert.deepEqual(plugins.state.value.dirty, ["p"]);
			assert.equal(await served.digest(), first, "the pages are served the set before");
			// The page's base as built again (as after the restart that loads it); a change of the server's base alone
			// holds the page nothing.
			await writeFile(api, "export const api = 1;\n");
			await writeFile(join(dir, "server.ts"), "export const value = 2;\n");
			const published = await path.apply(context);
			assert.deepEqual(published.record.restartNeeded, [await realpath(join(dir, "server.ts"))]);
			assert.equal(published.record.steps.at(-1)?.hosts[0]?.kind, "reloaded");
			assert.deepEqual(plugins.state.value.dirty, []);
			const last = await served.digest();
			assert.notEqual(last, undefined, "p is served");
			assert.notEqual(last, first, "p's new script published");
		} finally {
			await served.close();
			web.close();
			plugins.close();
		}
	});

	it("ends at the server's close, recording nothing", async () => {
		const turn = Promise.withResolvers<void>();
		const chord = chordApply(turn.promise);
		const applied = applying(chord).apply(context);
		own.cancel(new Error("the server closed"));
		turn.resolve();
		await assert.rejects(applied, /the server closed/);
		assert.equal(records.followed.value, null);
	});
});

describe("a targeted apply", () => {
	it("rolls out what its predicate takes and records its scope; Apply's record has none", async () => {
		const chord = chordApply(Promise.resolve());
		const path = applying(chord);
		const scope: ApplyScope = { kind: "switch", plugins: [ids.plugin("acme.polls")] };
		const targeted = await path.applyOnly(scope, (name) => name === "polls", context);
		assert.deepEqual(targeted.record.scope, scope, "the targeted apply's scope recorded");
		assert.deepEqual(
			chord.taken.map((which) => [which("polls"), which("ports")]),
			[[true, false]],
		);
		const full = await path.apply(context);
		assert.equal(full.record.scope, undefined);
	});

	it("accepts installs only in Apply: a targeted apply publishes nothing outside its scope", async () => {
		const chord = chordApply(Promise.resolve());
		const path = applying(chord);
		const targeted = await path.applyOnly(
			{ kind: "recheck", plugins: [ids.plugin("acme.polls")] },
			(name) => name === "polls",
			context,
		);
		assert.equal(chord.accepts, 0);
		const full = await path.apply(context);
		assert.equal(chord.accepts, 1);
		assert.deepEqual(targeted.record.installs, undefined);
		assert.deepEqual(full.record.installs, LEFT);
	});
});
