// `pi.control.plugins` end to end (Pi Roam's real server with control, runner, harness and the probes, the owner's
// client over `/chord`): what the owner sees from a cold boot (every plugin folder with its root and verdict, a
// single-file one refused, a built-in titled by its manifest and its README read through the base's reader,
// discovery's problems, no apply yet, the running hosts), a plugin file saved turning it
// changed, a failing build recorded with Chord's located lines and kept failing and changed until a good apply, the
// command's answer being the same record, a plugin failing at the server's start shown until an apply repairs it with
// no restart, the record read again after a restart with the next number after it, a running worker's failures shown
// until it exits; what fails now coming only from the running hosts (a fresh server and a session's next worker report
// their own starts, a facet still broken stays failing across an unrelated apply, the last apply's record is history);
// an apply that reloads the control plugin itself recorded and followed again by the owner's page; Check again on a
// repaired folder shipping it alone (another plugin's edit left for Apply, a removed one running until it); each
// host's reports complete; a wrap's late reports of a session's older worker dropped, and a clean apply (the
// checkout's own plugins, real sessions) finding nothing changed and publishing no failures.
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type HostFailures,
	type PluginPath,
	type Reference,
	type RunningHost,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	type ApplyAnswer,
	ServerCommands,
	ServerRuntime,
	type WorkerIncarnation,
	type WorkerPluginsReport,
	WorkerRunners,
} from "@earendil-works/pi-roam/v1/server";
import { ids, owner as machineOwner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { recording } from "../../../test/observer.ts";
import { Probe } from "../../../test/plugins/probe/contract.ts";
import { AGENTS_PROBE, letIn, manifestOf, onlyBuiltIns, PROBE, pageHtml } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import { warmWorkers } from "../../../test/worker-cache.ts";
import { ControlPlugins } from "../contract.ts";
import { failingPlugins } from "../plugin-states.ts";

/**
 * Builds of the full checkout took 3-7 s alone and over 120 s under gate load. Only the clean apply still needs
 * the full checkout; even the smaller servers build and roll out real plugins.
 */
const BUILDS = { timeout: 600_000 };

/** The checkout's built-in plugins, which a case copies (no tests). */
const BUILT_IN = fileURLToPath(new URL("../../", import.meta.url));

let running: TestServer | undefined;

afterEach(async () => {
	await running?.close(context);
	running = undefined;
});

/**
 * A server on a new data directory whose user root holds `files` from its start; the built-in plugins of `edited` are
 * copies (no tests) in place of the built-in ones, in `copies`, for the case to edit. Control contributes tools to
 * the harness on the worker. Only plugins change: the bases need no recording.
 */
async function serverWith(files: Readonly<Record<string, string>>, edited: readonly string[] = []) {
	const dataDir = await mkdtemp(join(tmpdir(), "pi-roam-control-e2e-"));
	const copies = join(dataDir, "copies");
	for (const name of edited)
		await cp(join(BUILT_IN, name), join(copies, name), {
			recursive: true,
			filter: (path) => basename(path) !== "test",
		});
	const userRoot = join(dataDir, "plugins");
	for (const [path, text] of Object.entries(files)) {
		await mkdir(join(userRoot, path, ".."), { recursive: true });
		await writeFile(join(userRoot, path), text);
		// Each plugin folder (a folder holding a facet) with its manifest, named after it.
		const [folder, file] = path.split("/");
		if (file !== undefined && /^(web|server|worker)\.tsx?$/.test(file))
			await writeFile(join(userRoot, folder!, "plugin.json"), manifestOf(folder!));
	}
	running = await testServer(
		{
			dataDir,
			plugins: [PROBE, AGENTS_PROBE],
			shipped: edited.map((name) => join(copies, name)),
			leaveOut: [...onlyBuiltIns("control", "runner", "harness"), ...edited],
			bases: "installed",
		},
		context,
	);
	await warmWorkers((await running.host.registry(ServerRuntime, context)).value.cacheDir);
	return { t: running, copies, userRoot: await realpath(userRoot) };
}

/**
 * The owner's `pi.control.plugins` on `t`, its lists followed as the Plugins page follows them; beside it, each running
 * host's failures as the base publishes them (`ServerRuntime.plugins`, what the view's status, states and failing
 * list are made of), a host with none failing included (`failuresOf`).
 */
async function ownersView(t: TestServer): Promise<Reference<typeof ControlPlugins>> {
	const client = await t.client(await machineOwner(t, context), context);
	const view = await client.get(ControlPlugins, {}, context);
	(await view.plugins.watch(context)).start(async () => {});
	(await view.problems.watch(context)).start(async () => {});
	(await view.failing.watch(context)).start(async () => {});
	const runtime = (await t.host.registry(ServerRuntime, context)).value;
	const observer = recording<readonly HostFailures[]>();
	const attached = await runtime.plugins.failures(observer, context);
	hostFailures.set(view, () => observer.values.at(-1) ?? (attached?.value as readonly HostFailures[]));
	return view;
}

/** Each owner's view's base failures (see `ownersView`). */
const hostFailures = new WeakMap<object, () => readonly HostFailures[]>();

/** Each running host's failures now, as the base published them last, for `view` (see `ownersView`). */
function failuresOf(view: Reference<typeof ControlPlugins>): readonly HostFailures[] {
	return (hostFailures.get(view) as () => readonly HostFailures[])();
}

/** Waits until the base's failures for `view` satisfy `done`. */
function failuresWhen(
	view: Reference<typeof ControlPlugins>,
	done: (hosts: readonly HostFailures[]) => boolean,
	_what: string,
): Promise<readonly HostFailures[]> {
	return eventually(() => failuresOf(view), done);
}

/** A single-file plugin's facet that builds and sets up nothing. */
const WEB_OK = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** A server facet whose setup throws. */
const SETUP_THROWS =
	'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { throw new Error("setup threw"); });\n';

/**
 * Writes `text` over `file` in the user root, waits until `plugin` is dirty, applies through the owner's view and
 * waits for its record: the record's number.
 */
async function saveAndApply(
	view: Reference<typeof ControlPlugins>,
	userRoot: string,
	file: string,
	text: string,
	plugin: PluginPath,
): Promise<{ readonly seq: number }> {
	await writeFile(join(userRoot, file), text);
	await until(view.marks, ({ dirty }) => dirty.includes(plugin), within(`${plugin} changed`, context));
	const { seq } = await view.apply({}, context);
	await until(view.lastApply, (last) => last?.seq === seq, within("the record", context));
	return { seq };
}

/** The plugins failing now, as the chip and the tab read them. */
const failingNow = (view: Reference<typeof ControlPlugins>) => failingPlugins(failuresOf(view));

/** The state of Chord name `plugin`'s row as the owner's page lists it now. */
const rowState = (view: Reference<typeof ControlPlugins>, plugin: string) =>
	view.plugins.value.rows.find((row) => row.plugin === plugin)?.state;

/** Whether `host` is session `session`'s worker. */
const isSession = (host: RunningHost, session: string) => host.kind === "session" && host.session === session;

/** The sessions whose workers fail `plugin` now, sorted. */
const failingIn = (view: Reference<typeof ControlPlugins>, plugin: PluginPath) =>
	failuresOf(view)
		.flatMap(({ host, failed }) =>
			host.kind === "session" && failed.some((each) => each.plugin === plugin) ? [host.session] : [],
		)
		.sort();

describe("pi.control.plugins end to end", () => {
	it(
		"shows a cold boot, a saved plugin as changed, a failing build with its lines until a good apply, and the command's same record",
		BUILDS,
		async () => {
			const { t, userRoot } = await serverWith({
				"webonly.web.tsx": WEB_OK,
				"broken/web.tsx": WEB_OK,
				"junk/readme.txt": "not a plugin\n",
			});
			const view = await ownersView(t);
			await until(
				view.plugins,
				(list) => list.rows.some(({ plugin }) => plugin === "webonly"),
				within("the plugins", context),
			);
			// A single file is no plugin folder: listed refused with why, never loaded.
			assert.deepEqual(
				view.plugins.value.rows.find(({ plugin }) => plugin === "webonly"),
				{
					plugin: "webonly",
					root: userRoot,
					origin: "yours",
					rootRequired: false,
					manifest: null,
					warnings: 0,
					needs: 0,
					state: { kind: "refused", reason: "a plugin needs a folder with plugin.json" },
					switch: null,
				},
			);
			const control = view.plugins.value.rows.find(({ plugin }) => plugin === "control");
			assert.equal(control?.manifest?.title, "Plugins", "a built-in titled by its manifest");
			assert.deepEqual(control?.switch, { kind: "required", why: { kind: "base" } });
			// Its own files through the base's reader, at the folder its row names.
			const key = { plugin: ids.pluginPath("control"), root: control!.root };
			assert.equal(basename((await view.details(key, context)).folder), "control");
			const readme = await view.file({ ...key, file: { kind: "readme" } }, context);
			assert.ok(readme.kind === "text" && readme.text.startsWith("# Plugins\n"), "its README");
			assert.ok(view.problems.value.rows.some(({ path }) => path === join(userRoot, "junk")));
			assert.deepEqual(view.status.value, { kind: "none" });
			const before = view.lastApply.value;
			assert.equal(before, null, "no apply yet");
			assert.ok(failuresOf(view).some(({ host, failed }) => host.kind === "server" && failed.length === 0));

			// With installed bases, requesting the page starts the first web build. Edit a script the page runs.
			await pageHtml(t.port);
			await writeFile(join(userRoot, "broken/web.tsx"), "export const broken = ;\n");
			await until(
				view.marks,
				({ dirty }) => dirty.includes(ids.pluginPath("broken")),
				within("broken changed", context),
			);
			const { seq } = await view.apply({}, context);
			await until(view.lastApply, (last) => last?.seq === seq, within("the record", context));
			const web = view.lastApply.value?.steps.find(({ name }) => name === "web")?.hosts[0];
			assert.equal(web?.kind, "reloaded");
			const lines = web?.kind === "reloaded" ? web.failed.find(({ plugin }) => plugin === "broken")?.lines : [];
			assert.match(lines?.[0] ?? "", /^web\.tsx:1:\d+: /);
			// A failed build stays dirty: failed, changed since.
			await until(
				view.marks,
				({ dirty }) => dirty.includes(ids.pluginPath("broken")),
				within("still dirty", context),
			);
			await until(
				view.plugins,
				() => rowState(view, "broken")?.kind === "failed",
				within("its row failed", context),
			);
			assert.deepEqual(rowState(view, "broken"), { kind: "failed", changedSince: true });

			// The command `pi-roam apply` runs: the same path, its answer the record with its lines.
			const command = (await t.host.registry(ServerCommands, context)).value.get("apply")!;
			const { lines: printed, ...record } = (await command.run(context)) as ApplyAnswer;
			assert.equal(record.seq, seq + 1);
			assert.ok(printed.some((line) => /^ {4}web\.tsx:1:\d+: /.test(line)));
			await until(view.lastApply, (last) => last?.seq === record.seq, within("the command's record", context));
			assert.deepEqual(view.lastApply.value, record);

			await writeFile(join(userRoot, "broken/web.tsx"), WEB_OK);
			await until(
				view.marks,
				({ dirty }) => dirty.includes(ids.pluginPath("broken")),
				within("fixed changed", context),
			);
			const fixed = await view.apply({}, context);
			await until(view.lastApply, (last) => last?.seq === fixed.seq, within("the good record", context));
			await until(
				view.marks,
				({ dirty }) => !dirty.includes(ids.pluginPath("broken")),
				within("broken clean", context),
			);
			assert.equal(failingNow(view).has(ids.pluginPath("broken")), false);
			await until(
				view.plugins,
				() => rowState(view, "broken")?.kind === "loaded",
				within("its row loaded", context),
			);
		},
	);

	it(
		"shows a plugin failing at the server's start until an apply repairs it, and the record across a restart",
		BUILDS,
		async () => {
			const { t, userRoot } = await serverWith({ "failing/server.ts": SETUP_THROWS });
			const view = await ownersView(t);
			const server = failuresOf(view).find(({ host }) => host.kind === "server");
			assert.deepEqual(
				server?.failed.map(({ plugin }) => plugin),
				["failing"],
			);
			assert.ok(server?.failed[0]?.lines.some((line) => line.includes("setup threw")));
			const first = await view.apply({}, context);

			const next = await t.restart(context);
			running = next;
			const again = await ownersView(next);
			assert.equal(again.lastApply.value?.seq, first.seq);
			assert.ok(failingNow(again).has(ids.pluginPath("failing")));
			await writeFile(join(userRoot, "failing/server.ts"), WEB_OK);
			await until(
				again.marks,
				({ dirty }) => dirty.includes(ids.pluginPath("failing")),
				within("failing changed", context),
			);
			const repaired = await again.apply({}, context);
			assert.equal(repaired.seq, first.seq + 1);
			await until(again.lastApply, (last) => last?.seq === repaired.seq, within("the repair", context));
			await failuresWhen(
				again,
				(hosts) => hosts.find(({ host }) => host.kind === "server")?.failed.length === 0,
				"no start failure",
			);
			assert.equal(failingNow(again).has(ids.pluginPath("failing")), false);
		},
	);

	it("shows a running worker with its failing plugin, and nothing of it once it exited", BUILDS, async () => {
		const { t } = await serverWith({ "wfail/worker.ts": SETUP_THROWS });
		const owner = await machineOwner(t, context);
		const view = await ownersView(t);
		await letIn(t.host, ids.session("s1"), owner, context);
		const probe = await (await t.client(owner, context)).get(Probe, { session: ids.session("s1") }, context);
		await failuresWhen(
			view,
			(hosts) =>
				hosts.some(({ host, failed }) => isSession(host, "s1") && failed.some(({ plugin }) => plugin === "wfail")),
			"the worker's failure",
		);
		await probe.crash(context).catch(() => {});
		await failuresWhen(view, (hosts) => !hosts.some(({ host }) => isSession(host, "s1")), "the worker gone");
	});

	// Astra, piece B round 1, must 8: the last apply's failure on "server" counted after a restart had repaired it.
	it(
		"counts a failure of the last run's apply no more once a fresh server started healthy: the record stays history",
		BUILDS,
		async () => {
			const { t, userRoot } = await serverWith({ "sample/server.ts": WEB_OK });
			const view = await ownersView(t);
			const { seq } = await saveAndApply(view, userRoot, "sample/server.ts", SETUP_THROWS, ids.pluginPath("sample"));
			assert.deepEqual([...failingNow(view)], ["sample"]);
			await writeFile(join(userRoot, "sample/server.ts"), WEB_OK);
			running = await t.restart(context);
			const healthy = await ownersView(running);
			assert.equal(healthy.lastApply.value?.seq, seq);
			const failed = healthy.lastApply.value?.steps.find(({ name }) => name === "server")?.hosts[0];
			assert.ok(
				failed?.kind === "reloaded" && failed.failed.some(({ plugin }) => plugin === "sample"),
				"history kept",
			);
			assert.deepEqual(failuresOf(healthy).find(({ host }) => host.kind === "server")?.failed, []);
			assert.equal(failingNow(healthy).size, 0);
		},
	);

	// Astra, piece B round 1, must 8: an apply of another plugin rebuilds a failed one, which fails again there.
	it("keeps a facet that is still broken failing across an apply of another plugin", BUILDS, async () => {
		const { t, userRoot } = await serverWith({ "sample/server.ts": WEB_OK, "other/server.ts": WEB_OK });
		const view = await ownersView(t);
		await saveAndApply(view, userRoot, "sample/server.ts", SETUP_THROWS, ids.pluginPath("sample"));
		assert.equal(failingNow(view).has(ids.pluginPath("sample")), true);
		await saveAndApply(
			view,
			userRoot,
			"other/server.ts",
			`${WEB_OK}export const edited = 1;\n`,
			ids.pluginPath("other"),
		);
		assert.equal(failingNow(view).has(ids.pluginPath("sample")), true, JSON.stringify(failuresOf(view)));
		assert.equal(failingNow(view).has(ids.pluginPath("other")), false);
	});

	it("counts a worker's failure no more once the session's next worker started with the repair", BUILDS, async () => {
		const { t, userRoot } = await serverWith({ "wfail/worker.ts": SETUP_THROWS });
		const owner = await machineOwner(t, context);
		const view = await ownersView(t);
		await letIn(t.host, ids.session("s1"), owner, context);
		const probe = await (await t.client(owner, context)).get(Probe, { session: ids.session("s1") }, context);
		await failuresWhen(view, () => failingNow(view).has(ids.pluginPath("wfail")), "the worker's failure");
		// The repair, the worker gone; the apply clears the crash, so the held session starts its next worker.
		await writeFile(join(userRoot, "wfail/worker.ts"), WEB_OK);
		await until(view.marks, ({ dirty }) => dirty.includes(ids.pluginPath("wfail")), within("wfail changed", context));
		await probe.crash(context).catch(() => {});
		await failuresWhen(view, (hosts) => !hosts.some(({ host }) => isSession(host, "s1")), "gone");
		await view.apply({}, context);
		await failuresWhen(
			view,
			(hosts) => hosts.some(({ host, failed }) => isSession(host, "s1") && failed.length === 0),
			"the next worker",
		);
		assert.equal(failingNow(view).size, 0);
	});

	// Astra, piece B round 2: the base server and a session named `server` shared one entry.
	it("keeps the base server's failures apart from those of a session named server", BUILDS, async () => {
		const { t } = await serverWith({
			"base-broken/server.ts": SETUP_THROWS,
			"worker-broken/worker.ts": SETUP_THROWS,
		});
		const view = await ownersView(t);
		const owner = await machineOwner(t, context);
		assert.ok(failingNow(view).has(ids.pluginPath("base-broken")));
		await letIn(t.host, ids.session("server"), owner, context);
		await (await t.client(owner, context)).get(Probe, { session: ids.session("server") }, context);
		await failuresWhen(
			view,
			() => failingIn(view, ids.pluginPath("worker-broken")).includes(ids.session("server")),
			"the worker's start",
		);
		const base = failuresOf(view).find(({ host }) => host.kind === "server");
		assert.deepEqual(
			base?.failed.map(({ plugin }) => plugin),
			["base-broken"],
		);
	});

	// Astra, piece B round 2: an apply erased a worker's failure reported after its workers step took its list.
	it(
		"keeps the failure of a worker that started during an apply with the shipped bytes and failed them",
		BUILDS,
		async () => {
			const { t, userRoot } = await serverWith({ "fresh/worker.ts": WEB_OK });
			const view = await ownersView(t);
			const owner = await machineOwner(t, context);
			// A worker ran once, so worker facets run: an edit of one is a change to apply. It is gone before the apply.
			await letIn(t.host, ids.session("s0"), owner, context);
			const first = await (await t.client(owner, context)).get(Probe, { session: ids.session("s0") }, context);
			await failuresWhen(view, (hosts) => hosts.some(({ host }) => isSession(host, "s0")), "s0 running");
			const crashing = first.crash(context).catch(() => {});
			first.release();
			await crashing;
			await failuresWhen(view, (hosts) => !hosts.some(({ host }) => isSession(host, "s0")), "s0 gone");
			await letIn(t.host, ids.session("s1"), owner, context);
			const runner = (await t.host.registry(WorkerRunners, context)).value!;
			const reload = runner.reload.bind(runner);
			const enumerated = Promise.withResolvers<void>();
			const resume = Promise.withResolvers<void>();
			// The real runner's step runs; its answer waits until the session's worker started.
			runner.reload = async (ctx) => {
				const actual = await reload(ctx);
				enumerated.resolve();
				await resume.promise;
				return actual;
			};
			const applying = saveAndApply(view, userRoot, "fresh/worker.ts", SETUP_THROWS, ids.pluginPath("fresh"));
			try {
				await enumerated.promise;
				await (await t.client(owner, context)).get(Probe, { session: ids.session("s1") }, context);
				await failuresWhen(
					view,
					() => failingIn(view, ids.pluginPath("fresh")).includes(ids.session("s1")),
					"its start",
				);
			} finally {
				resume.resolve();
			}
			await applying;
			assert.equal(view.marks.value.dirty.includes(ids.pluginPath("fresh")), false);
			assert.deepEqual([...failingNow(view)], ["fresh"]);
		},
	);

	// Astra, piece B round 3: a worker's successful rollback stayed failing while another worker still failed.
	it(
		"clears a worker that runs a rollback's bytes, skipped by the step, while another worker fails them",
		BUILDS,
		async () => {
			const { t, userRoot } = await serverWith({ "conditional/worker.ts": WEB_OK });
			const view = await ownersView(t);
			const owner = await machineOwner(t, context);
			const client = await t.client(owner, context);
			for (const session of [ids.session("s1"), ids.session("s2")]) await letIn(t.host, session, owner, context);
			const [first] = await Promise.all(
				[ids.session("s1"), ids.session("s2")].map((session) => client.get(Probe, { session }, context)),
			);
			// Revision A sets up on s1's process only.
			const revisionA = `import { defineFacet } from "@earendil-works/pi-roam/v1";
export default defineFacet(() => {
	if (process.pid !== ${first!.pid.value}) throw new Error("resource unavailable");
});
`;
			await saveAndApply(view, userRoot, "conditional/worker.ts", revisionA, ids.pluginPath("conditional"));
			assert.deepEqual(failingIn(view, ids.pluginPath("conditional")), ["s2"]);
			// Revision B fails on both (each keeps A); restoring A ships to s2 only: s1 runs A already.
			await saveAndApply(view, userRoot, "conditional/worker.ts", SETUP_THROWS, ids.pluginPath("conditional"));
			assert.deepEqual(failingIn(view, ids.pluginPath("conditional")), ["s1", "s2"]);
			await saveAndApply(view, userRoot, "conditional/worker.ts", revisionA, ids.pluginPath("conditional"));
			const workers = view.lastApply.value?.steps.find(({ name }) => name === "workers")?.hosts;
			assert.deepEqual(
				workers?.map(({ host }) => host),
				["s2"],
			);
			assert.ok(view.marks.value.dirty.includes(ids.pluginPath("conditional")));
			assert.deepEqual(failingIn(view, ids.pluginPath("conditional")), ["s2"]);
		},
	);

	// Astra, piece B round 3: an uninstalled plugin stayed failing on a worker restarted before the workers step.
	it(
		"clears an uninstalled plugin from a worker restarted before the workers step, which reported it at its start",
		BUILDS,
		async () => {
			const { t, userRoot } = await serverWith({ "gone/worker.ts": SETUP_THROWS });
			const view = await ownersView(t);
			const owner = await machineOwner(t, context);
			await letIn(t.host, ids.session("s1"), owner, context);
			const probe = await (await t.client(owner, context)).get(Probe, { session: ids.session("s1") }, context);
			const before = probe.pid.value;
			await failuresWhen(
				view,
				() => failingIn(view, ids.pluginPath("gone")).includes(ids.session("s1")),
				"its start",
			);
			const runner = (await t.host.registry(WorkerRunners, context)).value!;
			// The server's step runs; the rollout waits after it, before the workers step.
			const serverReload = t.host.reload.bind(t.host);
			const serverDone = Promise.withResolvers<void>();
			const proceed = Promise.withResolvers<void>();
			t.host.reload = async (...args) => {
				const actual = await serverReload(...args);
				serverDone.resolve();
				await proceed.promise;
				return actual;
			};
			await rm(join(userRoot, "gone"), { recursive: true });
			const applying = view.apply({}, context);
			try {
				await serverDone.promise;
				await runner.stop(ids.session("s1"));
				await failuresWhen(view, (hosts) => !hosts.some(({ host }) => isSession(host, "s1")), "s1 gone");
				runner.retry(ids.session("s1"));
				await until(probe.pid, (pid) => pid !== before, within("its next worker", context));
				// It started on the current set, `gone` still in it.
				await failuresWhen(
					view,
					() => failingIn(view, ids.pluginPath("gone")).includes(ids.session("s1")),
					"its start",
				);
			} finally {
				proceed.resolve();
			}
			const { seq } = await applying;
			await until(view.lastApply, (last) => last?.seq === seq, within("the record", context));
			assert.deepEqual(
				view.lastApply.value?.steps.find(({ name }) => name === "workers")?.hosts,
				[],
				"the workers step skipped it",
			);
			assert.deepEqual(failingIn(view, ids.pluginPath("gone")), []);
		},
	);

	// Astra, piece B round 3: sessions named server and web beside the base entries, a restart and an exit mid-rollout.
	it(
		"keeps sessions named server and web apart from the base through a crash and a replacement during an apply",
		BUILDS,
		async () => {
			const { t, userRoot } = await serverWith({ "fresh/worker.ts": WEB_OK, "base-broken/server.ts": SETUP_THROWS });
			const view = await ownersView(t);
			const owner = await machineOwner(t, context);
			const client = await t.client(owner, context);
			const named = [ids.session("server"), ids.session("web")];
			for (const session of named) await letIn(t.host, session, owner, context);
			const [server, web] = await Promise.all(named.map((session) => client.get(Probe, { session }, context)));
			const pids = [server!.pid.value, web!.pid.value];
			const runner = (await t.host.registry(WorkerRunners, context)).value!;
			const reload = runner.reload.bind(runner);
			const enumerated = Promise.withResolvers<void>();
			const resume = Promise.withResolvers<void>();
			runner.reload = async (ctx) => {
				const actual = await reload(ctx);
				enumerated.resolve();
				await resume.promise;
				return actual;
			};
			// The old processes set the new facet up; a new one refuses it.
			const declines = `import { defineFacet } from "@earendil-works/pi-roam/v1";
export default defineFacet(() => {
	if (!${JSON.stringify(pids)}.includes(process.pid)) throw new Error("new process declines");
});
`;
			const applying = saveAndApply(view, userRoot, "fresh/worker.ts", declines, ids.pluginPath("fresh"));
			try {
				await enumerated.promise;
				await web!.crash(context).catch(() => {});
				await failuresWhen(view, (hosts) => !hosts.some(({ host }) => isSession(host, "web")), "web gone");
				await runner.stop(ids.session("server"));
				await failuresWhen(view, (hosts) => !hosts.some(({ host }) => isSession(host, "server")), "gone");
				runner.retry(ids.session("server"));
				await until(server!.pid, (pid) => pid !== pids[0], within("its next worker", context));
				await failuresWhen(
					view,
					() => failingIn(view, ids.pluginPath("fresh")).includes(ids.session("server")),
					"its start",
				);
			} finally {
				resume.resolve();
			}
			await applying;
			assert.deepEqual(
				failuresOf(view).map(({ host, failed }) => [host, failed.map(({ plugin }) => plugin)]),
				[
					[{ kind: "server" }, ["base-broken"]],
					[{ kind: "web" }, []],
					[{ kind: "session", session: "server" }, ["fresh"]],
				],
			);
		},
	);

	// Astra, piece B round 2: the control for the incarnation rule, a repair back to old bytes on a worker that skips.
	it("keeps a crashed worker's peer failing until a repair, then shows both workers clean", BUILDS, async () => {
		const { t, userRoot } = await serverWith({ "mixed/worker.ts": WEB_OK });
		const view = await ownersView(t);
		const owner = await machineOwner(t, context);
		const client = await t.client(owner, context);
		for (const session of [ids.session("s1"), ids.session("s2")]) await letIn(t.host, session, owner, context);
		const [first, second] = await Promise.all(
			[ids.session("s1"), ids.session("s2")].map((session) => client.get(Probe, { session }, context)),
		);
		await saveAndApply(view, userRoot, "mixed/worker.ts", SETUP_THROWS, ids.pluginPath("mixed"));
		assert.deepEqual(failingIn(view, ids.pluginPath("mixed")), ["s1", "s2"]);
		await first!.crash(context).catch(() => {});
		await failuresWhen(view, (hosts) => !hosts.some(({ host }) => isSession(host, "s1")), "s1 gone");
		assert.deepEqual(failingIn(view, ids.pluginPath("mixed")), ["s2"]);
		await saveAndApply(view, userRoot, "mixed/worker.ts", WEB_OK, ids.pluginPath("mixed"));
		await failuresWhen(
			view,
			(hosts) =>
				["s1", "s2"].every((s) => hosts.some(({ host, failed }) => isSession(host, s) && failed.length === 0)),
			"both workers clean",
		);
		assert.deepEqual(failingIn(view, ids.pluginPath("mixed")), []);
		assert.ok(second!.pid.value > 0);
	});

	it(
		"records an apply that reloads the control plugin itself, and the owner's page follows the new object",
		BUILDS,
		async () => {
			const { t, copies } = await serverWith({}, ["control"]);
			const view = await ownersView(t);
			const file = join(copies, "control", "server.ts");
			await writeFile(file, `${await readFile(file, "utf8")}\nexport const EDITED = 1;\n`);
			await until(
				view.marks,
				({ dirty }) => dirty.includes(ids.pluginPath("control")),
				within("control changed", context),
			);
			// The call runs on the object the apply restarts: its answer may be lost; the record is the base's.
			await view.apply({}, context).catch(() => undefined);
			await until(
				view.lastApply,
				(last) => last?.steps.find(({ name }) => name === "server")?.hosts[0]?.kind === "reloaded",
				within("the record after the restart", context),
			);
			await until(view.state, (state) => state.kind === "live", within("live again", context));
			// The apply call ran on the object it restarted: once the rest of the apply outlasts the reload drain bound (5 s,
			// a loaded machine's builds), the host cuts the call and reports it. Nothing else may be reported.
			const cut = (error: (typeof t.errors)[number]) =>
				error.kind === "host" &&
				error.error.kind === "drain_timeout" &&
				error.error.object === "pi.control.plugins";
			assert.deepEqual(
				t.errors.filter((error) => !cut(error)),
				[],
			);
		},
	);

	// Opus, final review of ERNDL-1838 (design §5, plugins-e2e): Check again through the control object.
	it(
		"ships only the folder checked again, an unrelated edit left for Apply and a removed plugin running until it",
		BUILDS,
		async () => {
			const { t, userRoot } = await serverWith({
				"fixed/server.ts": WEB_OK,
				"other/server.ts": WEB_OK,
				"gone/server.ts": WEB_OK,
			});
			const view = await ownersView(t);
			const { plugins } = (await t.host.registry(ServerRuntime, context)).value;
			const runs = () =>
				(plugins.rows().applied().kinds.server ?? [])
					.map(({ plugin }) => plugin)
					.filter((plugin) => ["fixed", "other", "gone"].includes(plugin))
					.sort();
			assert.deepEqual(runs(), ["fixed", "gone", "other"]);
			// `fixed` is refused (its manifest broken) and so runs nowhere after an apply.
			await writeFile(join(userRoot, "fixed", "plugin.json"), "{ not json");
			const broke = await view.apply({}, context);
			await until(view.lastApply, (last) => last?.seq === broke.seq, within("the record", context));
			await until(view.plugins, () => rowState(view, "fixed")?.kind === "refused", within("fixed refused", context));
			assert.deepEqual(runs(), ["gone", "other"]);
			// `gone` leaves the disk, `other` is edited, and `fixed` is repaired: Check again on `fixed` alone.
			await rm(join(userRoot, "gone"), { recursive: true });
			await writeFile(join(userRoot, "other", "server.ts"), `${WEB_OK}// edited\n`);
			await writeFile(join(userRoot, "fixed", "plugin.json"), manifestOf("fixed"));
			// Check again scans all saved files even if the filesystem missed the edit to `other`.
			const answer = await view.recheck({ plugin: ids.pluginPath("fixed"), root: userRoot }, context);
			assert.equal(answer.kind, "applied", JSON.stringify(answer));
			await until(view.lastApply, (last) => last?.seq === answer.seq, within("the recheck record", context));
			assert.deepEqual(runs(), ["fixed", "gone", "other"], "fixed runs, gone still runs");
			assert.ok(view.marks.value.dirty.includes(ids.pluginPath("other")), "other's edit is left for Apply");
			const { seq } = await view.apply({}, context);
			await until(view.lastApply, (last) => last?.seq === seq, within("the record", context));
			assert.deepEqual(runs(), ["fixed", "other"], "a full Apply removes gone");
			assert.ok(!view.marks.value.dirty.includes(ids.pluginPath("other")));
			assert.deepEqual(t.errors, []);
		},
	);
});

// What the live failures rely on: each host's report lists every plugin failing there against the set it was told to
// run, so the latest report replaces the host's entry. These pin it on the real server, workers and page.
describe("each host's reports are complete", () => {
	/** The failed plugins of step `name`'s host `host` in the last apply's record. */
	const failedIn = (view: Reference<typeof ControlPlugins>, name: string, host: string) => {
		const found = view.lastApply.value?.steps
			.find((step) => step.name === name)
			?.hosts.find((each) => each.host === host);
		return found?.kind === "reloaded" ? found.failed.map(({ plugin }) => plugin) : undefined;
	};

	it(
		"lists a server plugin whose setup failed at the start again at the next reload, an apply of another plugin",
		BUILDS,
		async () => {
			const { t, userRoot } = await serverWith({ "sbroken/server.ts": SETUP_THROWS, "other/server.ts": WEB_OK });
			const view = await ownersView(t);
			await saveAndApply(
				view,
				userRoot,
				"other/server.ts",
				`${WEB_OK}export const edited = 1;\n`,
				ids.pluginPath("other"),
			);
			assert.deepEqual(failedIn(view, "server", "server"), ["sbroken"]);
		},
	);

	it(
		"lists a server plugin whose setup failed at a reload again at the next one, also with nothing changed",
		BUILDS,
		async () => {
			const { t, userRoot } = await serverWith({ "sbroken/server.ts": WEB_OK });
			const view = await ownersView(t);
			await saveAndApply(view, userRoot, "sbroken/server.ts", SETUP_THROWS, ids.pluginPath("sbroken"));
			assert.deepEqual(failedIn(view, "server", "server"), ["sbroken"]);
			const { seq } = await view.apply({}, context);
			await until(view.lastApply, (last) => last?.seq === seq, within("the second record", context));
			assert.deepEqual(failedIn(view, "server", "server"), ["sbroken"]);
		},
	);

	it("lists a worker plugin whose setup failed at the worker's start again at its next reload", BUILDS, async () => {
		const { t, userRoot } = await serverWith({ "wbroken/worker.ts": SETUP_THROWS, "wother/worker.ts": WEB_OK });
		const owner = await machineOwner(t, context);
		const view = await ownersView(t);
		await letIn(t.host, ids.session("s1"), owner, context);
		await (await t.client(owner, context)).get(Probe, { session: ids.session("s1") }, context);
		await saveAndApply(
			view,
			userRoot,
			"wother/worker.ts",
			`${WEB_OK}export const edited = 1;\n`,
			ids.pluginPath("wother"),
		);
		assert.deepEqual(failedIn(view, "workers", "s1"), ["wbroken"]);
	});

	it("lists every failed web build in each publication, also when nothing changed", BUILDS, async () => {
		const { t, userRoot } = await serverWith({ "wb/web.tsx": WEB_OK });
		const view = await ownersView(t);
		await pageHtml(t.port);
		await saveAndApply(view, userRoot, "wb/web.tsx", "export const broken = ;\n", ids.pluginPath("wb"));
		assert.deepEqual(failedIn(view, "web", "web"), ["wb"]);
		const { seq } = await view.apply({}, context);
		await until(view.lastApply, (last) => last?.seq === seq, within("the second record", context));
		assert.deepEqual(failedIn(view, "web", "web"), ["wb"]);
	});
});

// Astra, piece B round 3 recheck: a runner wrap delivering an old worker's reports after its successor's `ready` showed
// the old worker's failure, then removed the successor's entry. And a clean apply published every host's unchanged list
// twice (the server's and the page's steps).
describe("what the owner's failures publish", () => {
	/** A worker facet whose setup throws, naming its process. */
	const REFUSES = `import { defineFacet } from "@earendil-works/pi-roam/v1";
export default defineFacet(() => {
	throw new Error(\`refused by \${process.pid}\`);
});
`;

	/** The failure lines session `session`'s worker shows now. */
	const linesOf = (view: Reference<typeof ControlPlugins>, session: string) =>
		failuresOf(view)
			.find(({ host }) => isSession(host, session))
			?.failed.flatMap(({ lines }) => lines) ?? [];

	it(
		"keeps a session's newer worker when a wrap delivers the older one's ready and exit after the successor is ready",
		BUILDS,
		async () => {
			const { t } = await serverWith({ "refuses/worker.ts": REFUSES });
			const view = await ownersView(t);
			const owner = await machineOwner(t, context);
			await letIn(t.host, ids.session("s1"), owner, context);
			const runtime = (await t.host.registry(ServerRuntime, context)).value;
			const delivered = runtime.workerReported;
			// A wrap's channel per worker: the first worker's reports wait, in their order, until the test lets them through.
			let first: WorkerIncarnation | undefined;
			const held: WorkerPluginsReport[] = [];
			runtime.workerReported = (session, report) => {
				if (session === "s1") first ??= report.incarnation;
				if (session === "s1" && report.incarnation === first) held.push(report);
				else delivered(session, report);
			};
			const probe = await (await t.client(owner, context)).get(Probe, { session: ids.session("s1") }, context);
			const old = probe.pid.value;
			const runner = (await t.host.registry(WorkerRunners, context)).value!;
			await eventually(
				() => runner.state()[ids.session("s1")],
				(state) => state?.status === "running" && state.pid === old,
			);
			await runner.stop(ids.session("s1"));
			runner.retry(ids.session("s1"));
			await until(probe.pid, (pid) => pid !== old, within("the next worker", context));
			const next = probe.pid.value;
			await failuresWhen(
				view,
				() => linesOf(view, "s1").some((line) => line.endsWith(`refused by ${next}`)),
				"the next worker's ready",
			);
			const reports = await eventually(
				() => held.map(({ kind }) => kind),
				(kinds) => kinds.length === 2,
			);
			assert.deepEqual(reports, ["ready", "exited"]);
			const observer = recording<unknown>();
			const attached = await runtime.plugins.failures(observer, context);
			try {
				for (const report of held) delivered(ids.session("s1"), report);
				assert.deepEqual(observer.values, []);
			} finally {
				attached?.detach();
			}
			assert.ok(
				linesOf(view, "s1").some((line) => line.endsWith(`refused by ${next}`)),
				JSON.stringify({ old, next, shown: linesOf(view, "s1") }),
			);
		},
	);

	// Astra, piece B round 3 recheck 2: the next worker's `ready` with the same (empty) list, before its predecessor's
	// exit arrived, published the unchanged list once.
	it(
		"publishes nothing when a healthy worker's successor is ready before the worker's exit arrives",
		BUILDS,
		async () => {
			const { t } = await serverWith({});
			const view = await ownersView(t);
			// The page's first build publishes a new host: finish it before observing the worker's replacement.
			await pageHtml(t.port);
			await failuresWhen(view, (failures) => failures.some(({ host }) => host.kind === "web"), "the page's entry");
			const owner = await machineOwner(t, context);
			await letIn(t.host, ids.session("s1"), owner, context);
			const runtime = (await t.host.registry(ServerRuntime, context)).value;
			const delivered = runtime.workerReported;
			// A wrap's channel holding the session's exits from the stop on. An exit before it is delivered: a worker started
			// before the probe's hold reached it may idle out first (300 ms here), and its exit is no part of this case
			// (ERNDL-1412: held, it was delivered as the stopped worker's).
			const held: WorkerPluginsReport[] = [];
			let holding = false;
			runtime.workerReported = (session, report) => {
				if (holding && session === "s1" && report.kind === "exited") held.push(report);
				else delivered(session, report);
			};
			const probe = await (await t.client(owner, context)).get(Probe, { session: ids.session("s1") }, context);
			const runner = (await t.host.registry(WorkerRunners, context)).value!;
			// A worker's `ready` is reported once the runner shows it running, which can be after its link is live (the
			// probe answering) and after the owner's view showed an earlier worker's entry (ERNDL-1412).
			const readyReported = (pid: number) =>
				eventually(
					() => runner.state()[ids.session("s1")],
					(state) => state?.status === "running" && state.pid === pid,
				);
			await readyReported(probe.pid.value);
			const old = probe.pid.value;
			const observer = recording<unknown>();
			const attached = await runtime.plugins.failures(observer, context);
			try {
				assert.ok(attached?.value, "observing failures before the worker restarts");
				holding = true;
				await runner.stop(ids.session("s1"));
				runner.retry(ids.session("s1"));
				await until(probe.pid, (pid) => pid !== old, within("the next worker", context));
				await readyReported(probe.pid.value);
				assert.equal(held.length, 1);
				delivered(ids.session("s1"), held[0]!);
				assert.deepEqual(observer.values, []);
			} finally {
				attached?.detach();
			}
			const now = await runtime.plugins.failures(recording(), context);
			assert.equal(now?.value, attached.value);
			now?.detach();
		},
	);

	it("publishes nothing for a clean apply with nothing edited", BUILDS, async () => {
		// The checkout's own plugins and real sessions: it edits nothing, so no copy (whose builds would find folders they
		// import outside the roots and count them changed) and no plugin left out.
		const t = await testServer({ plugins: [PROBE] }, context);
		running = t;
		const runtime = (await t.host.registry(ServerRuntime, context)).value;
		await warmWorkers(runtime.cacheDir);
		const view = await ownersView(t);
		const start = (await t.host.registry(ServerCommands, context)).value.get("probe.start");
		assert.ok(start !== undefined, "the probe's command");
		// Two real sessions, each with its worker started and held.
		await start.run(context);
		await start.run(context);
		assert.deepEqual(t.plugins.value.dirty, [], "nothing marked changed before the apply");
		await t.apply(context);
		await failuresWhen(
			view,
			(hosts) => hosts.length === 4 && hosts.every(({ failed }) => failed.length === 0),
			"the four hosts",
		);
		const observer = recording<unknown>();
		const attached = await runtime.plugins.failures(observer, context);
		try {
			await t.apply(context);
			assert.deepEqual(observer.values, []);
		} finally {
			attached?.detach();
		}
	});
});
