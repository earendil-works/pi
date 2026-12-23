// The runner plugin on Pi Roam's real server (`testServer` of `/v1/testing`), reloaded, asked to stop, and closed with
// the server. Each case takes its own server: the cases apply, close, gate starts and check the whole runner's state.
// A reload edits a copy of just the runner and applies once the edit is marked. The old runner stops every worker; the
// apply's worker step is the new runner's, so a worker plugin changed in the same apply reaches the worker the new
// runner started. A held session comes back by itself: the route's resolve waits for the next runner while there is
// none, starts again on it a start the old runner refused at its close, and resolves again a session whose worker the
// old runner stopped before its handshake, and a session the old runner failed (a crash) is recovered on the new one, a
// stopped one kept stopped. A stop keeps a held session stopped until `retry`, also through an apply after a crash; an
// apply after a crash starts a held session again; a retry while a stop waits for a start under way leaves the holder
// live. A held session whose worker lost its link comes back on a new worker without a retry, a second loss within the
// minute failing it; a crashed one comes back after the backoff. A server's close stops its workers cleanly, running or still starting, also when their exits count
// before the runner's close: none is reported as a crash or a failed start. Through a wrap that adapts the link
// (`test/plugins/bridge/`, closes carried both ways): a hold reaches the worker, an exit before its channel's close
// fails the session with the exit's reason and arms no kill after it, a stop asked while the start ran is a stop.
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, thingsMessages, until } from "@earendil-works/pi-roam/v1";
import { type PluginScript, processLock, ServerRuntime, WorkerRunners } from "@earendil-works/pi-roam/v1/server";
import { ids, type TestServer, type TestServerOptions, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Probe } from "../../../test/plugins/probe/contract.ts";
import {
	AGENTS_PROBE,
	ANN,
	alive,
	constantContract,
	constantPlugin,
	letIn,
	manifestOf,
	onlyBuiltIns,
	PROBE,
	written,
} from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import { warmWorkers } from "../../../test/worker-cache.ts";
import { GRACE_MS } from "../worker-process.ts";

/**
 * The guard of a case whose work is builds, CPU-bound: each of these reloads the runner (an edit, a build, an apply):
 * 3-4 s alone, up to 116 s in the gates (ERNDL-1516; ERNDL-1515 would cut the work). A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

/** The runner plugin's name, as its dirty mark names it. */
const RUNNER = ids.pluginPath("runner");

/** The worker plugin a test writes (`constantPlugin`) and its contract. */
const MARKED = "marked";
const Marked = constantContract(MARKED);

/** The test plugin whose wrap adapts every start's link (outside the runner's directory: plugins never nest). */
const BRIDGE = fileURLToPath(new URL("../../../test/plugins/bridge/", import.meta.url));

/**
 * The test plugin whose native a server's close closes before the runner's, once every worker's exit counted: the
 * order a loaded machine may give.
 */
const SLOW_CLOSE = fileURLToPath(new URL("../../../test/plugins/slow-close/", import.meta.url));

/** How long a worker whose link is gone gets before its group is killed (`worker-process.ts`). */
const GRACE = GRACE_MS;

/** The checkout's runner plugin, which a test copies to edit it. */
const RUNNER_PLUGIN = fileURLToPath(new URL("../", import.meta.url));

/** A test's server whose runner plugin is a copy the test edits (`copy`, its folder). */
type EditableServer = { readonly t: TestServer; readonly copy: string };

let running: TestServer | undefined;

afterEach(async () => {
	await running?.close(context);
	running = undefined;
});

/**
 * The base supplies the session route and worker runtime; the probes supply admission and a worker to drive. No
 * other built-in runs beside the runner. Only plugins change: the real builds and rollout, no base-file scans.
 */
async function runnerServer({
	plugins = [],
	leaveOut = onlyBuiltIns("runner"),
	...options
}: Pick<TestServerOptions, "plugins" | "shipped" | "leaveOut" | "dataDir"> = {}): Promise<TestServer> {
	running = await testServer(
		{ ...options, bases: "installed", plugins: [PROBE, AGENTS_PROBE, ...plugins], leaveOut },
		context,
	);
	await warmWorkers((await running.host.registry(ServerRuntime, context)).value.cacheDir);
	return running;
}

/** A private copy of the runner (no tests) in place of the built-in one. */
async function editableServer(): Promise<EditableServer> {
	const dataDir = await mkdtemp(join(tmpdir(), "pi-roam-e2e-"));
	const copy = join(dataDir, "runner");
	await cp(RUNNER_PLUGIN, copy, { recursive: true, filter: (path) => basename(path) !== "test" });
	const t = await runnerServer({ dataDir, shipped: [copy], leaveOut: onlyBuiltIns() });
	return { t, copy };
}

/** A session Ann is let in on, its id, and a client signed in as Ann. */
async function oneSession(t: TestServer) {
	const session = ids.session(`s${++sessions}`);
	await letIn(t.host, session, ANN, context);
	return { client: await t.client(ANN, context), session };
}

/** How many sessions `oneSession` made: each its own session. */
let sessions = 0;

/**
 * Edits the runner plugin's code (a comment would build the same script), waits until the plugins' marks show it (and
 * whatever `marked` asks for), applies once, and gives the new runner.
 */
async function reloadRunner(
	{ t, copy }: EditableServer,
	marked: (marks: typeof t.plugins.value) => boolean = () => true,
) {
	const before = (await t.host.registry(WorkerRunners, context)).value;
	const file = join(copy, "local-runner.ts");
	await writeFile(file, (await readFile(file, "utf8")).replace("runner: closed", "runner: closed now"));
	await until(
		t.plugins,
		(marks) => marks.dirty.includes(RUNNER) && marked(marks),
		within("the runner's edit marked", context),
	);
	const result = await t.apply(context);
	assert.equal(result.stopped, undefined);
	// The apply restarted the runner's object: its successor is contributed once the old runner closed, after the apply.
	const runner = await until(
		await t.host.registry(WorkerRunners, context),
		(now) => now !== undefined && now !== before,
		within("the new runner", context),
	);
	if (runner === undefined) return assert.fail("no runner");
	return runner;
}

describe("a reload of the runner plugin", () => {
	it(
		"a held session comes back on a new worker, its holder's reference working again without a retry",
		BUILDS,
		async () => {
			const editable = await editableServer();
			const { t } = editable;
			const { client, session } = await oneSession(t);
			const held = await client.get(Probe, { session }, context);
			const pid = held.pid.value;
			await reloadRunner(editable);
			await until(held.pid, (now) => now !== pid, within("the new worker's pid", context));
			assert.ok(!alive(pid), "the old runner stopped its worker");
			assert.ok(alive(held.pid.value), "the holder's reference reaches the new worker");
			// A call on the same reference reaches the new worker.
			await held.busy(0, context);
			assert.deepEqual(t.errors, []);
		},
	);

	it(
		"a first hold whose start the old runner took before it was withdrawn starts on the new runner (Astra B4)",
		BUILDS,
		async () => {
			const editable = await editableServer();
			const { t } = editable;
			const runtime = (await t.host.registry(ServerRuntime, context)).value;
			const scripts = runtime.workerScripts;
			const read = Promise.withResolvers<void>();
			const gate = Promise.withResolvers<void>();
			let first = true;
			// The old runner's start reads the scripts and waits there until the runner was replaced.
			runtime.workerScripts = async (ctx): Promise<readonly PluginScript[]> => {
				const current = await scripts(ctx);
				if (first) {
					first = false;
					read.resolve();
					await gate.promise;
				}
				return current;
			};
			const { client, session } = await oneSession(t);
			// A hold, not a get: the get's ready deadline (the host's 60 s) would race the reload's build under load.
			const held = client.hold(Probe, { session }, context);
			await read.promise;
			try {
				await reloadRunner(editable);
			} finally {
				gate.resolve();
			}
			await until(
				held.state,
				(state) => state.kind === "live",
				within("the holder live on the new runner", context),
			);
			await held.busy(0, context);
			assert.deepEqual(t.errors, []);
		},
	);

	it(
		"a hold whose worker the old runner stopped before its handshake comes back on the new runner",
		BUILDS,
		async () => {
			const editable = await editableServer();
			const { t } = editable;
			const { client, session } = await oneSession(t);
			// The session's lock held (the runner names it): its worker forks and waits for it, before it greets the server.
			const dir = join(t.dataDir, "workers", session);
			const lock = await processLock(`pi-roam-session:${dir}`, context);
			// A hold, not a get: the get's ready deadline (the host's 60 s) would race the reload's build under load.
			const held = client.hold(Probe, { session }, context);
			try {
				await eventually(
					() => t.workers(context),
					(workers) => workers[session]?.status === "starting",
				);
				// Not just forked: the old worker made its directory, the step before taking the lock.
				await eventually(() => readdir(dir));
				const runner = await reloadRunner(editable);
				await eventually(
					() => runner.state(),
					(state) => state[session]?.status === "starting",
				);
			} finally {
				await lock.release();
			}
			await until(
				held.state,
				(state) => state.kind === "live",
				within("the holder live on the new runner", context),
			);
			await held.busy(0, context);
		},
	);

	it(
		"an apply that also changes a worker plugin leaves the new runner's worker on the new worker scripts",
		BUILDS,
		async () => {
			const editable = await editableServer();
			const { t } = editable;
			// A plugin of the user's root written after the start: an apply discovers it.
			await written(join(t.userRoot, MARKED, "plugin.json"), manifestOf(MARKED));
			await writeFile(join(t.userRoot, MARKED, "worker.ts"), constantPlugin(MARKED, "1"));
			await until(t.plugins, ({ set }) => set, within("the new plugin marked", context));
			assert.equal((await t.apply(context)).stopped, undefined);
			const { client, session } = await oneSession(t);
			const held = await client.get(Marked, { session }, context);
			assert.equal(held.value.value, "1");
			await writeFile(join(t.userRoot, MARKED, "worker.ts"), constantPlugin(MARKED, "2"));
			await reloadRunner(editable, ({ dirty }) => dirty.includes(MARKED));
			await until(held.value, (value) => value === "2", within("the new worker script's value", context));
		},
	);
});

describe("a reload of the runner plugin after a crash", () => {
	// Astra, ERNDL-1295 review round 2 (must 1): the old runner's failures went with it, and the new runner knew none:
	// the crashed session's holder stayed failed.
	it(
		"recovers the crashed held session on the new runner: its holder's reference works without a retry",
		BUILDS,
		async () => {
			const editable = await editableServer();
			const { t } = editable;
			const { client, session } = await oneSession(t);
			const held = await client.get(Probe, { session }, context);
			const pid = held.pid.value;
			const old = (await t.host.registry(WorkerRunners, context)).value ?? assert.fail("no runner");
			await held.crash(context);
			await eventually(
				() => old.state(),
				(state) => state[session]?.status === "failed",
			);
			await until(held.state, (state) => state.kind === "failed", within("the crash seen", context));
			await reloadRunner(editable);
			await until(held.pid, (now) => now !== pid, within("the new worker's pid", context));
			await held.busy(0, context);
		},
	);

	it("keeps a session stopped after its crash stopped through the replacement, until retry", BUILDS, async () => {
		const editable = await editableServer();
		const { t } = editable;
		const { client, session } = await oneSession(t);
		const held = await client.get(Probe, { session }, context);
		const pid = held.pid.value;
		const old = (await t.host.registry(WorkerRunners, context)).value ?? assert.fail("no runner");
		await held.crash(context);
		await eventually(
			() => old.state(),
			(state) => state[session]?.status === "failed",
		);
		await old.stop(session);
		await until(
			held.state,
			(state) => state.kind === "failed" && /suspended/.test(state.cause.error.message),
			within("the hold suspended before the replacement", context),
		);
		const next = await reloadRunner(editable);
		assert.ok(held.state.value.kind === "failed" && /suspended/.test(held.state.value.cause.error.message));
		assert.equal(next.state()[session], undefined, "the new runner started nothing");
		next.retry(session);
		await until(held.pid, (now) => now !== pid, within("the new worker's pid", context));
	});
});

describe("a server's close", () => {
	// clean-runner round 6 (Opus M1): the host closed the workers' links before the runner's stop, the lost link armed a
	// kill as a crash, and the stop that followed was swallowed: every live worker was reported crashed at every close.
	// The slow close lets the worker's exit count before the runner's close: a lost link then, its session to start
	// again, until the runner counted as closing from its object's end.
	it("stops its live workers cleanly: none is reported as a crash", async () => {
		const t = await runnerServer({ plugins: [SLOW_CLOSE] });
		const { client, session } = await oneSession(t);
		const held = await client.get(Probe, { session }, context);
		const pid = held.pid.value;
		const reported: string[] = [];
		const spy = mock.method(console, "error", (...args: unknown[]) => void reported.push(args.map(String).join(" ")));
		try {
			await t.close(context);
		} finally {
			spy.mock.restore();
		}
		assert.ok(!alive(pid), "the worker exited");
		assert.deepEqual(
			reported.filter((line) => line.includes("runner")),
			[],
		);
	});

	// A worker that has not said `ready` (it waits for its session's lock) when the close ends its link: a failed start,
	// "its link was lost (closed by the server)", until the close counted as its stop.
	it("stops a worker still starting cleanly: no failed start is reported", async () => {
		const t = await runnerServer({ plugins: [SLOW_CLOSE] });
		const { client, session } = await oneSession(t);
		const runner = (await t.host.registry(WorkerRunners, context)).value;
		if (runner === undefined) return assert.fail("no runner");
		const dir = join(t.dataDir, "workers", session);
		// The session's lock held: the worker forks, makes its directory and waits for the lock, never ready.
		const lock = await processLock(`pi-roam-session:${dir}`, context);
		const reported: string[] = [];
		const spy = mock.method(console, "error", (...args: unknown[]) => void reported.push(args.map(String).join(" ")));
		try {
			client.hold(Probe, { session }, context);
			await eventually(
				() => runner.state(),
				(state) => state[session]?.status === "starting",
			);
			await eventually(() => readdir(dir));
			await t.close(context);
		} finally {
			spy.mock.restore();
			await lock.release();
		}
		assert.deepEqual(t.errors, []);
		assert.deepEqual(
			reported.filter((line) => line.includes("runner")),
			[],
		);
		assert.deepEqual(runner.state(), {});
	});
});

describe("a stop of a held session", () => {
	it("keeps its worker stopped until retry; its holder's reference then reaches a new worker (Sol S6)", async () => {
		const t = await runnerServer();
		const { client, session } = await oneSession(t);
		const held = await client.get(Probe, { session }, context);
		const pid = held.pid.value;
		const runner = (await t.host.registry(WorkerRunners, context)).value;
		if (runner === undefined) return assert.fail("no runner");
		await runner.stop(session);
		assert.ok(!alive(pid), "the worker stopped");
		const failed = await until(held.state, (state) => state.kind === "failed", within("the hold failing", context));
		assert.ok(failed.kind === "failed" && failed.cause.kind === "waiting");
		assert.match(failed.cause.error.message, /suspended/);
		assert.equal((await t.workers(context))[session], undefined, "nothing started it again");
		runner.retry(session);
		await until(held.pid, (now) => now !== pid, within("the new worker's pid", context));
		await held.busy(0, context);
	});
});

describe("a lost link", () => {
	// A server that stalled past the worker's heartbeat left the session failed for good: every open refused it.
	it("a held session whose worker closed its link comes back on a new worker without a retry; a second loss within the minute fails it", async () => {
		const t = await runnerServer();
		const { client, session } = await oneSession(t);
		const held = await client.get(Probe, { session }, context);
		const pid = held.pid.value;
		// Its answer may lose the race with the worker's close of its channel: either is an outcome.
		await held.unlink(context).catch(() => null);
		await until(held.pid, (now) => now !== pid, within("the new worker's pid", context));
		await held.busy(0, context);
		await held.unlink(context).catch(() => null);
		const failed = await until(held.state, (state) => state.kind === "failed", within("the hold failing", context));
		assert.ok(failed.kind === "failed");
		assert.match(failed.cause.error.message, /lost its link \(closed by the worker\) again within 60 s of the last/);
	});
});

describe("a crash", () => {
	// The security review before the release: a crash failed the session for good (nothing in production calls
	// `retry`), so whatever a person sent that crashed the worker kept the session from everyone until the owner applied.
	it("a held session whose worker crashed comes back on a new worker after the backoff, without a retry or an apply", async () => {
		const t = await runnerServer();
		const { client, session } = await oneSession(t);
		const held = await client.get(Probe, { session }, context);
		const pid = held.pid.value;
		await held.crash(context);
		await until(held.state, (state) => state.kind === "failed", within("the crash seen", context));
		await until(held.pid, (now) => now !== pid, within("the new worker's pid", context));
		await held.busy(0, context);
	});
});

describe("Pi's code changed on disk under the running server", () => {
	it("a session opened then says Pi needs a restart, one whose worker runs goes on; an apply tries again", async () => {
		const t = await runnerServer();
		const runtime = (await t.host.registry(ServerRuntime, context)).value;
		const { client, session } = await oneSession(t);
		const running = await client.get(Probe, { session }, context);
		// The server's contracts, as if the workers' code had moved on from them since it started.
		const { contracts } = runtime.worker;
		assert.ok(contracts);
		Object.assign(runtime.worker, { contracts: `${contracts} before` });
		const later = await oneSession(t);
		const held = later.client.hold(Probe, { session: later.session }, context);
		const refused = await until(
			held.state,
			(state) => state.kind === "failed" && state.cause.kind === "denied",
			within("the session refused", context),
		);
		assert.ok(refused.kind === "failed");
		const { error } = refused.cause;
		assert.deepEqual(error.details, { message: thingsMessages.message("restartToContinue") });
		await running.busy(0, context);
		Object.assign(runtime.worker, { contracts });
		await t.apply(context);
		await until(held.state, (state) => state.kind === "live", within("the session's worker", context));
		await held.busy(0, context);
	});
});

describe("a rollout after a crash, and a stop that races a retry", () => {
	// Astra M1, ERNDL-1295 review round 1: an apply recovers a crashed session (the route resolves it again for its
	// holders), and never lifts a stop asked after the crash.
	it("an apply after a crash starts the held session again: its holder's reference works without a retry", async () => {
		const t = await runnerServer();
		const { client, session } = await oneSession(t);
		const held = await client.get(Probe, { session }, context);
		const pid = held.pid.value;
		await held.crash(context);
		await until(held.state, (state) => state.kind === "failed", within("the crash seen", context));
		await eventually(
			() => t.workers(context),
			(workers) => workers[session]?.status === "failed",
		);
		assert.equal((await t.apply(context)).stopped, undefined);
		await until(held.pid, (now) => now !== pid, within("the new worker's pid", context));
		await held.busy(0, context);
	});

	it("a stop after a crash stays in force through an apply, until retry", async () => {
		const t = await runnerServer();
		const { client, session } = await oneSession(t);
		const held = await client.get(Probe, { session }, context);
		const pid = held.pid.value;
		const runner = (await t.host.registry(WorkerRunners, context)).value ?? assert.fail("no runner");
		await held.crash(context);
		await eventually(
			() => runner.state(),
			(state) => state[session]?.status === "failed",
		);
		await runner.stop(session);
		await until(
			held.state,
			(state) => state.kind === "failed" && /suspended/.test(state.cause.error.message),
			within("the hold suspended", context),
		);
		assert.equal((await t.apply(context)).stopped, undefined);
		assert.equal((await t.workers(context))[session], undefined, "the apply started nothing");
		assert.equal(held.state.value.kind, "failed", "the hold stays suspended");
		runner.retry(session);
		await until(held.pid, (now) => now !== pid, within("the new worker's pid", context));
		await held.busy(0, context);
	});

	// Astra M2, ERNDL-1295 review round 1: the stop queued behind a start under way killed what that start forked after
	// a retry had lifted the stop and the route had taken its link: the holder failed, nothing resolved it again.
	it("a retry while a stop waits for a start under way leaves the holder live, without another retry", async () => {
		const t = await runnerServer();
		const { client, session } = await oneSession(t);
		const runtime = (await t.host.registry(ServerRuntime, context)).value;
		const runner = (await t.host.registry(WorkerRunners, context)).value ?? assert.fail("no runner");
		const scripts = runtime.workerScripts;
		const reading = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		let reads = 0;
		// The start's read of the scripts waits until the stop and the retry were asked.
		runtime.workerScripts = async (ctx): Promise<readonly PluginScript[]> => {
			const current = await scripts(ctx);
			if (++reads === 1) {
				reading.resolve();
				await release.promise;
			}
			return current;
		};
		const holding = client.hold(Probe, { session }, context);
		try {
			await reading.promise;
			const stopped = runner.stop(session);
			runner.retry(session);
			release.resolve();
			await stopped;
		} finally {
			release.resolve();
		}
		await until(holding.state, (state) => state.kind === "live", within("the holder live again", context));
		await holding.busy(0, context);
	});
});

describe("a wrap that adapts the link (the bridge)", () => {
	it("a hold through it reaches the worker; released, the worker's idle exit is clean", async () => {
		const t = await runnerServer({ plugins: [BRIDGE] });
		const { client, session } = await oneSession(t);
		const held = await client.get(Probe, { session }, context);
		await held.busy(0, context);
		// Released, the worker idles out and leaves.
		held.release();
		await eventually(
			() => t.workers(context),
			(workers) => workers[session] === undefined,
		);
		assert.deepEqual(t.errors, []);
	});

	// clean-runner round 6 (Astra M1, found through this bridge): the exit's cleanup closed the link before it marked the
	// exit, the bridge closed back from its close listener, and the close told then armed a kill of a process group that
	// may be another process's by then. Wait out the real worker-process grace (GRACE_MS) to catch that kill.
	it("an exit through it before its channel's close fails the session with the exit's reason, and arms no kill after it (slow)", async () => {
		const t = await runnerServer({ plugins: [BRIDGE] });
		const { client, session } = await oneSession(t);
		const held = await client.get(Probe, { session }, context);
		const pid = held.pid.value;
		const kill = mock.method(process, "kill");
		let orphan: number | undefined;
		try {
			orphan = await held.vanish({}, context);
			const failed = await eventually(
				() => t.workers(context),
				(workers) => workers[session]?.status === "failed",
			);
			assert.deepEqual(failed[session], { status: "failed", reason: "exited (code 1)" });
			const atExit = kill.mock.calls.filter(({ arguments: [target] }) => target === -pid).length;
			// The bridge closes back from its close listeners meanwhile: a kill armed then would come after the grace.
			await new Promise((resolve) => setTimeout(resolve, GRACE + 500));
			assert.equal(
				kill.mock.calls.filter(({ arguments: [target] }) => target === -pid).length,
				atExit,
				"no kill after the exit's own",
			);
		} finally {
			kill.mock.restore();
			if (orphan !== undefined) process.kill(orphan, "SIGKILL");
		}
	});

	it("a stop asked while the start ran is a stop: the route refuses the bridged link, no failure", async () => {
		const t = await runnerServer({ plugins: [BRIDGE] });
		const { client, session } = await oneSession(t);
		const runtime = (await t.host.registry(ServerRuntime, context)).value;
		const runner = (await t.host.registry(WorkerRunners, context)).value ?? assert.fail("no runner");
		const scripts = runtime.workerScripts;
		const reading = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		let reads = 0;
		runtime.workerScripts = async (ctx): Promise<readonly PluginScript[]> => {
			const current = await scripts(ctx);
			if (++reads === 1) {
				reading.resolve();
				await release.promise;
			}
			return current;
		};
		const holding = client.hold(Probe, { session }, context);
		try {
			await reading.promise;
			const stopped = runner.stop(session);
			release.resolve();
			await stopped;
		} finally {
			release.resolve();
		}
		const failed = await until(
			holding.state,
			(state) => state.kind === "failed",
			within("the hold suspended", context),
		);
		assert.ok(failed.kind === "failed" && /suspended/.test(failed.cause.error.message));
		assert.deepEqual(await t.workers(context), {}, "no failure, nothing running");
		assert.deepEqual(t.errors, []);
	});
});
