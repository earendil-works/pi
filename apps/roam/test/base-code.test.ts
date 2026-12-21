// The records of Pi Roam's bases (`src/base-code.ts`), on Chord's real plugins component and base child, over files of
// the test's own: nothing is recorded before the first apply or the owner's `pi.control.plugins` (`record`: once, no
// wait); then the page's base (its build's inputs), the server's code (its start script's graph) and the workers'
// (their entry's), so an edit of any names the file; a file edited after the code was loaded and before the scan
// counts; a comparison waits until each scan's record reached Chord; a scan that fails is not compared, reported, and
// tried again at the next apply, once however many applies ask; a page base that did not build is recorded as never
// built; the wait ends at its caller's abort and at the server's close; a caller already gone starts nothing, one
// leaving later ends only its wait; the server's close during the recording reports nothing; a scan past its deadline
// is killed (its base child gone), not compared, and tried again at the next apply, but a recording that failed after
// its scan answered keeps its error; a page build past its deadline is not compared and reported once, its deadline
// counted once from the recording's start (also for a build a page request began earlier: no one sees when), the scans
// recorded behind it, and the page compared once its build ends; the page base's files are named as Chord names them
// (through a link: the real path), so `pageRead` keeps the files of a changed list the page base read, none for a page
// base that did not build; a release records nothing. The deadlines pass when a case says (`deadlines`).

import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { promisify } from "node:util";
import { type Context, BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/chord/context";
import { createPlugins, type Plugins } from "@earendil-works/chord/plugins";
import { nodeBaseInputs, type SurfaceBuilt, webSurface } from "@earendil-works/chord/surfaces";
import { type EpochMs, epochNow, type ServerBase, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { BASE_RECORD_MS, BaseRecords, type BaseRecordsOptions, INSTALLED_BASES } from "../src/base-code.ts";
import { deadlines, eventually } from "./until.ts";

/** What a test made: closed after it. */
const made: (() => Promise<void> | void)[] = [];

afterEach(async () => {
	for (const close of made.splice(0).reverse()) await close();
});

/** Three bases of the test's own in a new directory: each an entry importing a file of its own. */
async function bases() {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-base-code-")));
	made.push(() => rm(dir, { recursive: true, force: true }));
	for (const name of ["server", "worker", "page"]) {
		await mkdir(join(dir, name));
		await writeFile(join(dir, name, "entry.ts"), 'import { part } from "./part.ts";\nexport const value = part;\n');
		await writeFile(join(dir, name, "part.ts"), "export const part = 1;\n");
	}
	await mkdir(join(dir, "plugins"));
	const plugins = createPlugins(
		{ roots: [{ path: join(dir, "plugins"), required: false }], kinds: {}, onError: () => {} },
		context,
	);
	made.push(() => plugins.close());
	// Keep the setup files' sub-millisecond timestamps before the millisecond-resolution load times in `records`.
	await new Promise((resolve) => setTimeout(resolve, 20));
	return { dir, plugins };
}

/**
 * Records over `dir`'s bases: the page "built" from its entry's graph (as a build records its inputs), unless `page`.
 */
function records(
	dir: string,
	plugins: BaseRecordsOptions["plugins"],
	own: Context,
	more: { readonly page?: () => Promise<SurfaceBuilt>; readonly loadedAt?: EpochMs } = {},
) {
	const reported: { base: ServerBase; error: unknown }[] = [];
	let builds = 0;
	const options: BaseRecordsOptions = {
		plugins,
		page: {
			entry: join(dir, "page", "entry.ts"),
			build:
				more.page ??
				(async () => {
					builds++;
					return {
						kind: "built",
						base: "hash",
						inputs: await nodeBaseInputs(join(dir, "page", "entry.ts"), [], context),
					};
				}),
		},
		bootstrap: join(dir, "server", "entry.ts"),
		worker: { entry: join(dir, "worker", "entry.ts"), execArgv: [] },
		// Loaded once its files were written: only the edits a case makes after count as made since.
		loadedAt: more.loadedAt ?? epochNow(),
		report: (base, error) => void reported.push({ base, error }),
	};
	return { records: new BaseRecords(options, own), reported, builds: () => builds };
}

/** What the records add to `plugins` (its `watchBase`), counted: one call per base recorded. */
function counting(plugins: Plugins): {
	readonly plugins: BaseRecordsOptions["plugins"];
	readonly recorded: () => number;
} {
	let recorded = 0;
	return {
		plugins: {
			watchBase: (inputs) => {
				recorded++;
				return plugins.watchBase(inputs);
			},
		},
		recorded: () => recorded,
	};
}

/** The page's kind, for a case with the real web surface. */
const WEB_KIND = { web: { platform: "browser", hostPackages: [] } } as const;

/** Only this test process's base children. Unlike `ps --ppid`, `pgrep -P` works on macOS too. */
function baseChildren(): string[] {
	const result = spawnSync("pgrep", ["-P", String(process.pid), "-f", "base-child"], { encoding: "utf8" });
	if (result.error) throw result.error;
	if (result.status === 1) return []; // No matches.
	assert.equal(result.status, 0, result.stderr);
	return result.stdout.trim().split("\n");
}

/** A context of the server's own: cancelled after the test (its close). */
function server(): ReturnType<typeof withCancel> {
	const own = withCancel(context);
	made.push(() => own.cancel(new Error("closed")));
	return own;
}

describe("the bases' records", () => {
	it("records nothing before the first apply; then each base, so an edit of any names its file", async () => {
		const { dir, plugins } = await bases();
		const { records: based, builds } = records(dir, plugins, server().context);
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.equal(builds(), 0, "nothing built or scanned before the first apply");
		assert.deepEqual(await based.compared(context), { kind: "compared" });
		assert.deepEqual(await plugins.changedBase(context), []);
		for (const name of ["server", "worker", "page"])
			await writeFile(join(dir, name, "part.ts"), "export const part = 2;\n");
		assert.deepEqual(
			await plugins.changedBase(context),
			["page", "server", "worker"].map((name) => join(dir, name, "part.ts")),
		);
	});

	it("counts a file edited after the code was loaded, before the scan", async () => {
		const { dir, plugins } = await bases();
		const loadedAt = epochNow();
		await new Promise((resolve) => setTimeout(resolve, 20));
		await writeFile(join(dir, "worker", "part.ts"), "export const part = 2;\n");
		const { records: based } = records(dir, plugins, server().context, { loadedAt });
		assert.deepEqual(await based.compared(context), { kind: "compared" });
		assert.deepEqual(await plugins.changedBase(context), [join(dir, "worker", "part.ts")]);
	});

	it("does not compare a base whose scan failed, reports it, and scans it again at the next apply", async () => {
		const { dir, plugins } = await bases();
		await writeFile(join(dir, "server", "part.ts"), "export const part = ;\n");
		const { records: based, reported } = records(dir, plugins, server().context);
		const first = await based.compared(context);
		assert.equal(first.kind, "not_compared");
		assert.deepEqual(first.kind === "not_compared" ? first.failed.map(({ base }) => base) : [], ["server"]);
		assert.deepEqual(
			reported.map(({ base }) => base),
			["server"],
		);
		await writeFile(join(dir, "server", "part.ts"), "export const part = 3;\n");
		assert.deepEqual(await based.compared(context), { kind: "compared" });
		await writeFile(join(dir, "server", "part.ts"), "export const part = 4;\n");
		assert.deepEqual(await plugins.changedBase(context), [join(dir, "server", "part.ts")]);
	});

	it("records a page base that did not build as never built: restart needed names its entry", async () => {
		const { dir, plugins } = await bases();
		const failed = async (): Promise<SurfaceBuilt> => ({ kind: "failed", error: new Error("no page") });
		const { records: based, reported } = records(dir, plugins, server().context, { page: failed });
		assert.deepEqual(await based.compared(context), { kind: "compared" });
		assert.deepEqual(await plugins.changedBase(context), [join(dir, "page", "entry.ts")]);
		assert.deepEqual(
			reported.map(({ base }) => base),
			["web"],
		);
	});

	it("names the page base's files as Chord does, one read through a link included: pageRead keeps those of a list it read", async () => {
		const { dir, plugins } = await bases();
		await symlink(join(dir, "page"), join(dir, "linked"));
		// The page's build read its part through the link: Chord names the file by its real path.
		const page = async (): Promise<SurfaceBuilt> => ({
			kind: "built",
			base: "hash",
			inputs: await nodeBaseInputs(join(dir, "linked", "entry.ts"), [], context),
		});
		const { records: based } = records(dir, plugins, server().context, { page });
		assert.deepEqual(based.pageRead([join(dir, "page", "part.ts")]), [], "nothing before the record");
		assert.deepEqual(await based.compared(context), { kind: "compared" });
		await writeFile(join(dir, "page", "part.ts"), "export const part = 2;\n");
		await writeFile(join(dir, "server", "part.ts"), "export const part = 2;\n");
		const changed = await plugins.changedBase(context);
		assert.deepEqual(changed, [join(dir, "page", "part.ts"), join(dir, "server", "part.ts")]);
		assert.deepEqual(based.pageRead(changed), [join(dir, "page", "part.ts")]);
	});

	it("keeps no page files for a page base that did not build: pageRead names none", async () => {
		const { dir, plugins } = await bases();
		const failed = async (): Promise<SurfaceBuilt> => ({ kind: "failed", error: new Error("no page") });
		const { records: based } = records(dir, plugins, server().context, { page: failed });
		await based.compared(context);
		assert.deepEqual(based.pageRead(await plugins.changedBase(context)), []);
	});

	it("ends an apply's wait at its context's abort, and every wait at the server's close", async () => {
		const { dir, plugins } = await bases();
		const never = (): Promise<SurfaceBuilt> => new Promise(() => {});
		const own = server();
		const { records: based } = records(dir, plugins, own.context, { page: never });
		const caller = withCancel(context);
		const waiting = based.compared(caller.context);
		caller.cancel(new Error("the caller left"));
		await assert.rejects(waiting, /the caller left/);
		const second = based.compared(context);
		own.cancel(new Error("the server closed"));
		await assert.rejects(second, /the server closed/);
	});

	it("kills a scan past its deadline: the base not compared, its child gone; the next apply scans it again", async (t) => {
		const armed = deadlines(t);
		const { dir, plugins } = await bases();
		const counted = counting(plugins);
		// A pipe nobody writes to: the base child's read of the server's file blocks for good.
		const part = join(dir, "server", "part.ts");
		await rm(part);
		await promisify(execFile)("mkfifo", [part]);
		const { records: based, reported } = records(dir, counted.plugins, server().context);
		const comparing = based.compared(context);
		// The page and the workers recorded; the server's scan waits on the pipe in its base child.
		await eventually(counted.recorded, (n) => n === 2);
		await eventually(baseChildren, (pids) => pids.length === 1);
		for (const deadline of armed) deadline.pass();
		const late = `the scan took longer than ${BASE_RECORD_MS / 1000} s`;
		assert.deepEqual(await comparing, { kind: "not_compared", failed: [{ base: "server", error: late }] });
		assert.deepEqual(
			reported.map(({ base, error }) => ({ base, error: String(error) })),
			[{ base: "server", error: `Error: ${late}` }],
		);
		await eventually(baseChildren, (pids) => pids.length === 0);
		await rm(part);
		await writeFile(part, "export const part = 3;\n");
		assert.deepEqual(await based.compared(context), { kind: "compared" });
		await writeFile(part, "export const part = 4;\n");
		assert.deepEqual(await plugins.changedBase(context), [part]);
	});

	// Astra, review round 1: a recording that failed after its scan answered was told as a scan too late.
	// A scan counted as recorded before Chord had its record let a second apply's comparison answer `compared` while an
	// edit of that base was not yet named.
	it("answers a comparison only once each scan's record reached Chord: a second one waits while it is held", async () => {
		const { dir, plugins } = await bases();
		const [serverEntry, workerEntry] = ["server", "worker"].map((name) => join(dir, name, "entry.ts"));
		const held = Promise.withResolvers<void>();
		const reached = Promise.withResolvers<void>();
		const workerRecorded = Promise.withResolvers<void>();
		const holding: BaseRecordsOptions["plugins"] = {
			watchBase: async (inputs) => {
				if (inputs.has(serverEntry!)) {
					reached.resolve();
					await held.promise;
				}
				await plugins.watchBase(inputs);
				if (inputs.has(workerEntry!)) workerRecorded.resolve();
			},
		};
		const { records: based } = records(dir, holding, server().context);
		const first = based.compared(context);
		// The server's record held at Chord's door, the workers' recorded: only the server's scan is under way.
		await Promise.all([reached.promise, workerRecorded.promise]);
		let answered = false;
		const second = based.compared(context).then((comparison) => {
			answered = true;
			return comparison;
		});
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(answered, false, "the second comparison waits for the server base's record");
		held.resolve();
		assert.deepEqual(await second, { kind: "compared" });
		assert.deepEqual(await first, { kind: "compared" });
		await writeFile(join(dir, "server", "part.ts"), "export const part = 2;\n");
		assert.deepEqual(await plugins.changedBase(context), [join(dir, "server", "part.ts")]);
	});

	it("keeps the error of a recording that failed after its scan answered in time, its deadline passed since", async (t) => {
		const armed = deadlines(t);
		const { dir, plugins } = await bases();
		const [serverEntry, workerEntry] = ["server", "worker"].map((name) => join(dir, name, "entry.ts"));
		const watched = new Set<string>();
		const recording = Promise.withResolvers<void>();
		const watching: BaseRecordsOptions["plugins"] = {
			watchBase: async (inputs) => {
				for (const entry of [serverEntry!, workerEntry!]) if (inputs.has(entry)) watched.add(entry);
				if (inputs.has(serverEntry!)) await recording.promise;
				return plugins.watchBase(inputs);
			},
		};
		const { records: based } = records(dir, watching, server().context);
		const comparing = based.compared(context);
		await eventually(
			() => watched.size,
			(n) => n === 2,
		);
		for (const deadline of armed) deadline.pass();
		recording.reject(new Error("recording failed"));
		assert.deepEqual(await comparing, {
			kind: "not_compared",
			failed: [{ base: "server", error: "Error: recording failed" }],
		});
	});

	it("stops waiting for a page build past its deadline, once: the page not compared and reported, the scans recorded; compared once it ends", async (t) => {
		const armed = deadlines(t);
		const { dir, plugins } = await bases();
		const counted = counting(plugins);
		const build = Promise.withResolvers<SurfaceBuilt>();
		let builds = 0;
		const page = () => {
			builds++;
			return build.promise;
		};
		const { records: based, reported } = records(dir, counted.plugins, server().context, { page });
		const comparing = based.compared(context);
		assert.deepEqual(
			armed.map(({ ms }) => ms),
			[BASE_RECORD_MS],
			"the page's deadline",
		);
		armed[0]!.pass();
		const late = `the page's base build took longer than ${BASE_RECORD_MS / 1000} s`;
		const hung = { kind: "not_compared", failed: [{ base: "web", error: late }] };
		assert.deepEqual(await comparing, hung);
		assert.equal(counted.recorded(), 2, "the scans recorded behind the page's deadline");
		// Its deadline counted once: the next apply arms none and waits for nothing.
		assert.deepEqual(await based.compared(context), hung);
		assert.equal(armed.length, 3, "the page's deadline and the two scans'");
		assert.equal(based.pageLate(), late);
		assert.deepEqual(
			reported.map(({ base, error }) => ({ base, error: String(error) })),
			[{ base: "web", error: `Error: ${late}` }],
		);
		build.resolve({
			kind: "built",
			base: "hash",
			inputs: await nodeBaseInputs(join(dir, "page", "entry.ts"), [], context),
		});
		await eventually(
			() => based.compared(context),
			(comparison) => comparison.kind === "compared",
		);
		assert.equal(based.pageLate(), undefined);
		assert.equal(builds, 1);
		await writeFile(join(dir, "page", "part.ts"), "export const part = 2;\n");
		assert.deepEqual(await plugins.changedBase(context), [join(dir, "page", "part.ts")]);
	});

	// Astra, review round 1: a page request may begin the surface's build before any apply; Chord's web surface tells
	// no one when, so the page's deadline counts from the recording's start.
	it("counts the page's deadline from the recording's start, also when a page request began the build earlier", async (t) => {
		const armed = deadlines(t);
		const { dir } = await bases();
		const own = server();
		// The page's entry reads a pipe nobody writes to: the surface's build waits in its base child.
		await writeFile(join(dir, "page", "main.ts"), 'import "./held.ts";\n');
		await promisify(execFile)("mkfifo", [join(dir, "page", "held.ts")]);
		const plugins = createPlugins(
			{ roots: [{ path: join(dir, "plugins"), required: false }], kinds: WEB_KIND, onError: () => {} },
			context,
		);
		made.push(() => plugins.close());
		const web = webSurface({ plugins, entry: join(dir, "page", "main.ts"), routes: false }, own.context);
		made.push(() => web.close());
		const requested = web.pageAssets();
		await eventually(baseChildren, (pids) => pids.length === 1);
		assert.equal(armed.length, 0, "no deadline before the recording");
		// The record compares nothing here: the watcher would read the pipe.
		const { records: based } = records(dir, { watchBase: async () => {} }, own.context, { page: () => web.build() });
		const comparing = based.compared(context);
		assert.deepEqual(
			armed.map(({ ms }) => ms),
			[BASE_RECORD_MS],
			"the page's deadline, from the recording's start",
		);
		armed[0]!.pass();
		const late = `the page's base build took longer than ${BASE_RECORD_MS / 1000} s`;
		assert.deepEqual(await comparing, { kind: "not_compared", failed: [{ base: "web", error: late }] });
		web.close();
		assert.equal(await requested, undefined, "the surface's close ended its build");
	});

	it("scans a failed base once however many applies ask again", async () => {
		const { dir, plugins } = await bases();
		const counted = counting(plugins);
		await writeFile(join(dir, "server", "part.ts"), "export const part = ;\n");
		const { records: based } = records(dir, counted.plugins, server().context);
		assert.equal((await based.compared(context)).kind, "not_compared");
		assert.equal(counted.recorded(), 2, "the page and the workers recorded, the server not");
		await writeFile(join(dir, "server", "part.ts"), "export const part = 3;\n");
		// The first apply to resume marks the failed scan under way before the second resumes: one scan for both.
		const both = await Promise.all([based.compared(context), based.compared(context)]);
		assert.deepEqual(both, [{ kind: "compared" }, { kind: "compared" }]);
		assert.equal(counted.recorded(), 3, "the server's base recorded once");
	});

	// Astra, review round 6 (must): a first apply whose caller was already gone started the page's build, which a file
	// broken at that moment failed for good.
	it("starts nothing for a caller already gone; the next apply records every base", async () => {
		const { dir, plugins } = await bases();
		const counted = counting(plugins);
		const { records: based, builds } = records(dir, counted.plugins, server().context);
		const gone = withCancel(context);
		gone.cancel(new Error("the caller left"));
		await assert.rejects(based.compared(gone.context), /the caller left/);
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.equal(builds(), 0, "no page built");
		assert.equal(counted.recorded(), 0, "no base scanned");
		assert.deepEqual(await based.compared(context), { kind: "compared" });
		assert.equal(builds(), 1);
		assert.equal(counted.recorded(), 3);
	});

	it("ends only its own wait when a caller leaves during a scan: the next apply compares, the base recorded", async () => {
		const { dir, plugins } = await bases();
		const caller = withCancel(context);
		const { records: based } = records(dir, plugins, server().context, {
			// The caller leaves once the page is recorded, while the Node bases' scans run in the base child.
			page: async () => {
				const inputs = await nodeBaseInputs(join(dir, "page", "entry.ts"), [], context);
				setImmediate(() => caller.cancel(new Error("left during the scan")));
				return { kind: "built", base: "hash", inputs };
			},
		});
		await assert.rejects(based.compared(caller.context), /left during the scan/);
		assert.deepEqual(await based.compared(context), { kind: "compared" });
		await writeFile(join(dir, "server", "part.ts"), "export const part = 2;\n");
		assert.deepEqual(await plugins.changedBase(context), [join(dir, "server", "part.ts")]);
	});

	// Astra, review round 6 (should): closing a healthy server during the page's build reported a broken page base.
	it("reports nothing when the server closes during the page's build or the scans", async () => {
		for (const during of ["page", "scans"] as const) {
			const { dir, plugins } = await bases();
			const own = server();
			const building = Promise.withResolvers<void>();
			const closed = Promise.withResolvers<SurfaceBuilt>();
			const page =
				during === "page"
					? () => {
							building.resolve();
							// The surface's build ends as the server closes it.
							return closed.promise;
						}
					: async (): Promise<SurfaceBuilt> => {
							const inputs = await nodeBaseInputs(join(dir, "page", "entry.ts"), [], context);
							setImmediate(() => building.resolve());
							return { kind: "built", base: "hash", inputs };
						};
			const { records: based, reported } = records(dir, plugins, own.context, { page });
			const waiting = based.compared(context);
			await building.promise;
			own.cancel(new Error("the server closed"));
			closed.resolve({ kind: "failed", error: new Error("chord: the surface closed") });
			await assert.rejects(waiting, /the server closed/);
			await new Promise((resolve) => setTimeout(resolve, 50));
			assert.deepEqual(reported, [], `nothing reported for a close during the ${during}`);
		}
	});

	it("starts recording without a wait when the owner holds pi.control.plugins, once: an edit is named before any apply", async () => {
		const { dir, plugins } = await bases();
		const counted = counting(plugins);
		const { records: based, builds } = records(dir, counted.plugins, server().context);
		based.record();
		based.record();
		await eventually(counted.recorded, (n) => n === 3);
		assert.equal(builds(), 1);
		await writeFile(join(dir, "server", "part.ts"), "export const part = 2;\n");
		await until(
			plugins.state,
			({ base }) => base.includes(join(dir, "server", "part.ts")),
			within("the marks", context),
		);
		// The first apply finds the records made.
		assert.deepEqual(await based.compared(context), { kind: "compared" });
		assert.equal(counted.recorded(), 3);
	});

	it("records nothing in a release", async () => {
		INSTALLED_BASES.record();
		assert.deepEqual(await INSTALLED_BASES.compared(context), { kind: "compared" });
	});
});
