// The local runner against real processes. Its close (its plugin's object ends: a reload of the runner plugin, the
// server's close) stops every worker it runs at once, cleanly, forks nothing for a start it overtook, and is not held
// up by a start queued behind a worker that no longer answers; a rollout decides a worker still starting (forked or not
// yet) by the set it was started with and a ready one by what it says it runs (`PluginRuntime.runs`), ships exactly
// what the worker does not run yet, per plugin (a failed plugin keeps its old script), clears a crash's failure and is
// not held up by a start that failed; reloads settle when the worker exits; a stop suspends the session first, arms the
// kill once (also for a worker that said it leaves) and none for one that exited; a link the server closes once the
// start's context ended (a server's close) is a stop, starting or running; a link lost by either side gives the worker
// the grace to exit, and a running worker's exit after it (the server's close, its own close and an exit 0, or the
// grace's kill) is a lost link its session's next start recovers from once a minute (on the monotonic clock), a second
// within the minute failing it (a starting worker's lost link, or a non-zero exit after its own close, is a crash), a
// reload it interrupts failed, nothing armed or reported once the runner's object ended or it closed; an exit counts
// only once the server's store settled, as a crash when the worker's close failed; `pids` lists every worker process
// not exited. Most cases fork a stand-in worker (`stand-in.ts`) that speaks the control messages and is steered by the
// test over a socket; the session's lock, the worker's close and its own close of its link when no disconnect comes
// fork the real worker (`WORKER` of the base) with the fixture plugins in `workers/`, built by `workerScripts` as a Pi
// builds them, which tell the test over the same socket where they are: no test reads a process's state from `/proc`.
// What it reports of its workers' plugins (their `ready`, each reload's answer, their exit) reaches the base in that
// order, each report naming its worker's number, higher for each next worker of a session (also one a new runner
// starts). Workers start with Node's compile cache in the Pi's cache directory, and with the plugins excluded on
// purpose, told again (no reload) whenever a rollout finds them changed.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { getEventListeners } from "node:events";
import { closeSync, constants, openSync } from "node:fs";
import { mkdir, mkdtemp, open, readdir, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type Link,
	type PluginName,
	Session,
	type SessionId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { type PluginScript, processLock, type WorkerIncarnation } from "@earendil-works/pi-roam/v1/server";
import { ids, workerScripts } from "@earendil-works/pi-roam/v1/testing";
import { FORCED_EXIT_MS, WORKER } from "../../../test/base.ts";
import { collected, eventually } from "../../../test/until.ts";
import { warmWorkers } from "../../../test/worker-cache.ts";
import { LocalRunner, RECOVERY_MS, START_MS } from "../local-runner.ts";
import { GRACE_MS, type RunnerRuntime } from "../worker-process.ts";

/** The stand-in worker's entry. */
const STAND_IN = fileURLToPath(new URL("./stand-in.ts", import.meta.url));

/** The root of the real worker's fixture plugins. */
const WORKERS = fileURLToPath(new URL("./workers/", import.meta.url));

/** A stand-in worker as the test sees it: what it reported, and a word to it. */
type StandIn = { next(): Promise<{ readonly event: string; readonly scripts: string }>; say(word: string): void };

/** A worker script set of one plugin whose digest is `digest`. */
function scriptsOf(digest: string): readonly PluginScript[] {
	return scriptsWith({ p: digest });
}

/** A worker script set of plugins by name and digest. */
function scriptsWith(digests: Readonly<Record<string, string>>): readonly PluginScript[] {
	// A stand-in's scripts: it reads only the plugins' names and digests, so these short sets keep the rollout cases
	// legible (`p@1`, `q@2`); the real worker's cases build real scripts (`workerScripts`).
	return Object.entries(digests).map(([name, digest]) => ({
		plugin: { name },
		built: { kind: "script", digest },
	})) as unknown as PluginScript[];
}

/** The fixture plugin `name`'s script alone, of the fixtures' worker scripts `all`. */
function only(all: readonly PluginScript[], name: string): readonly PluginScript[] {
	const scripts = all.filter(({ plugin }) => plugin.name === name);
	return scripts.length === 1 ? scripts : assert.fail(`no fixture plugin ${name}`);
}

/** A session's address, as the route's stand-in reads it. */
type Addressed = { readonly params: { readonly session: SessionId } };

/** The sessions the cases run. */
const A = ids.session("a");
const B = ids.session("b");

/** The idle time of the worker whose end the fork case holds (shorter than the join it holds). */
const IDLE_MS = 1_000;

/** A runner on a data directory of its own, its stand-ins' gate, what its route was asked. */
type Rig = {
	readonly runner: LocalRunner;
	/** What the runner reads at each use: a second runner on the same data directory takes it too. */
	readonly runtime: RunnerRuntime;
	/** The worker scripts a start or a rollout reads; replace it to change them. */
	scripts: () => Promise<readonly PluginScript[]>;
	/** The plugins excluded on purpose a start or a rollout reads; replace it to change them. */
	excluded: readonly PluginName[];
	/** When the commits queued in the server's store settled (none are queued): replace it to hold an exit. */
	settled: () => Promise<void>;
	/** The route's `suspend`, `retry` and `recover` calls, in order. */
	readonly route: string[];
	/** What the runner reported of its workers' plugins (`workerReported`), in order: `<kind> <session>[: <failed>]`. */
	readonly reported: string[];
	/** The worker number each of those reports named, in the same order. */
	readonly incarnations: WorkerIncarnation[];
	/** The next stand-in that connects to the gate. */
	standIn(): Promise<StandIn>;
	close(): Promise<void>;
};

/** A rig whose workers are stand-ins (or `worker`'s processes), idle for `idleMs` before they stop themselves. */
async function rig(worker?: RunnerRuntime["worker"], idleMs = 60_000): Promise<Rig> {
	const dataDir = await mkdtemp(join(tmpdir(), "pi-roam-runner-"));
	// Apart from the data directory's cache/: the cache-path case checks that workers take this one.
	const cacheDir = join(dataDir, "elsewhere", "cache");
	await warmWorkers(cacheDir);
	const arrivals: Socket[] = [];
	const waiting: ((socket: Socket) => void)[] = [];
	const gate: Server = createServer((socket) => {
		const waiter = waiting.shift();
		if (waiter !== undefined) waiter(socket);
		else arrivals.push(socket);
	});
	await new Promise<void>((resolve) => gate.listen(join(dataDir, "gate.sock"), resolve));
	const route: string[] = [];
	const reported: string[] = [];
	const incarnations: WorkerIncarnation[] = [];
	/** What the route was asked for session `params.session`, and what its worker was doing then. */
	const asked = (call: string, { params }: Addressed): void =>
		void route.push(`${call} ${params.session}: ${t.runner.state()[params.session]?.status ?? "none"}`);
	// What the runner reads of the server's runtime: of its store only the queued commits, of the route its controls.
	const runtime: RunnerRuntime = {
		dataDir,
		cacheDir,
		store: { settled: () => t.settled() },
		// The stand-in imports the base's control messages from source, as the real worker of a checkout does.
		worker: worker ?? { entry: STAND_IN, execArgv: ["--conditions=source", "--disable-warning=ExperimentalWarning"] },
		workerIdleMs: idleMs,
		workerScripts: () => t.scripts(),
		excluded: () => t.excluded,
		workerReported: (session, report) => {
			const failed =
				report.kind === "exited" || report.kind === "runs" ? [] : report.report.failed.map(({ plugin }) => plugin);
			reported.push(`${report.kind} ${session}${failed.length === 0 ? "" : `: ${failed.join(", ")}`}`);
			incarnations.push(report.incarnation);
		},
		sessions: {
			suspend: (address) => {
				asked("suspend", address);
				return true;
			},
			retry: (address) => asked("retry", address),
			recover: (address) => asked("recover", address),
		},
	};
	const t: Rig = {
		runner: new LocalRunner(() => runtime),
		runtime,
		scripts: async () => scriptsOf("1"),
		excluded: [],
		settled: async () => {},
		route,
		reported,
		incarnations,
		standIn: async () =>
			standInOf(arrivals.shift() ?? (await new Promise<Socket>((resolve) => waiting.push(resolve)))),
		close: async () => {
			await t.runner.close();
			await new Promise((resolve) => gate.close(resolve));
			await rm(dataDir, { recursive: true, force: true });
		},
	};
	return t;
}

/** The stand-in on `socket`: its lines in order. */
function standInOf(socket: Socket): StandIn {
	const lines: string[] = [];
	const waiting: ((line: string) => void)[] = [];
	let rest = "";
	socket.setEncoding("utf8");
	socket.on("data", (chunk: string) => {
		const parts = (rest + chunk).split("\n");
		rest = parts.pop() ?? "";
		for (const line of parts) {
			const waiter = waiting.shift();
			if (waiter !== undefined) waiter(line);
			else lines.push(line);
		}
	});
	socket.on("error", () => {});
	return {
		next: async () => JSON.parse(lines.shift() ?? (await new Promise<string>((resolve) => waiting.push(resolve)))),
		say: (word) => socket.write(`${word}\n`),
	};
}

/** The rollout step's reload, as an apply runs it: each host's result kind. */
async function rollout(t: Rig): Promise<{ readonly kind: string; readonly host: string }[]> {
	return (await t.runner.reload(context)).hosts.map(({ kind, host }) => ({ kind, host }));
}

/** Session `session`'s worker as `runner` sees it, once `done` holds for it. */
function stateOf(runner: LocalRunner, session: SessionId, done: (status: string | undefined) => boolean) {
	return eventually(
		() => runner.state()[session],
		(state) => done(state?.status),
	);
}

/** A stand-in started by `runner` (the rig's) and ready for session `session`: what it reported first, its link. */
async function ready(
	t: Rig,
	session = A,
	runner = t.runner,
): Promise<{ readonly worker: StandIn; readonly link: Link }> {
	const { link } = await runner.start(Session({ session }), context);
	const worker = await t.standIn();
	await worker.next();
	worker.say("ready");
	await stateOf(runner, session, (status) => status === "running");
	return { worker, link };
}

/** The pid of session `session`'s worker, which runs. */
function pidOf(runner: LocalRunner, session: SessionId): number {
	const state = runner.state()[session];
	return state?.status === "running" ? state.pid : assert.fail(JSON.stringify(state));
}

/** Whether `promise` settled within a few turns. */
async function settledSoon(promise: Promise<unknown>): Promise<boolean> {
	let settled = false;
	const done = (): void => {
		settled = true;
	};
	promise.then(done, done);
	for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
	return settled;
}

describe("what the local runner reports of its workers' plugins", () => {
	let t: Rig;
	beforeEach(async () => {
		t = await rig();
	});
	afterEach(() => t.close());

	it("reports a worker's ready, each reload's answer with what failed there, and its exit, in that order", async () => {
		t.scripts = async () => scriptsWith({ p: "1", q: "1" });
		await t.runner.start(Session({ session: A }), context);
		const worker = await t.standIn();
		await worker.next();
		worker.say("failing");
		assert.deepEqual(await worker.next(), { event: "failing", scripts: "" });
		worker.say("ready");
		await stateOf(t.runner, A, (status) => status === "running");
		t.scripts = async () => scriptsWith({ p: "2", q: "2" });
		assert.deepEqual(await rollout(t), [{ kind: "reloaded", host: "a" }]);
		worker.say("exit");
		await eventually(
			() => t.reported,
			(reported) => reported.includes("exited a"),
		);
		assert.deepEqual(t.reported, ["ready a: q", "reloaded a", "exited a"]);
	});

	it("reports a reload a ready worker skips because it runs the set: nothing fails there", async () => {
		const { worker } = await ready(t);
		assert.deepEqual(await rollout(t), [], "nothing shipped");
		assert.deepEqual(t.reported, ["ready a", "runs a"]);
		// A starting worker's skip reports nothing: its `ready` will.
		await t.runner.start(Session({ session: B }), context);
		const next = await t.standIn();
		await next.next();
		assert.deepEqual(await rollout(t), []);
		assert.deepEqual(t.reported, ["ready a", "runs a", "runs a"]);
		worker.say("exit");
		await eventually(
			() => t.reported,
			(reported) => reported.includes("exited a"),
		);
	});

	it("reports a skip decided at a reload's turn: a second apply of the set the first one is shipping", async () => {
		await ready(t);
		t.scripts = async () => scriptsOf("2");
		const shipping = rollout(t);
		const again = rollout(t);
		assert.deepEqual(await shipping, [{ kind: "reloaded", host: "a" }]);
		assert.deepEqual(await again, []);
		assert.deepEqual(t.reported, ["ready a", "reloaded a", "runs a"]);
	});

	it("names in each report the number of the worker that made it, higher for each next worker of the session, also of another runner", async () => {
		await ready(t);
		await rollout(t);
		await t.runner.stop(A);
		await ready(t);
		await t.runner.stop(A);
		// The runner plugin reloaded: a new runner on the same server, nothing of the old one's queues kept.
		const successor = new LocalRunner(() => t.runtime);
		try {
			await successor.start(Session({ session: A }), context);
			const worker = await t.standIn();
			await worker.next();
			worker.say("ready");
			await eventually(
				() => t.reported,
				(reported) => reported.length === 6,
			);
		} finally {
			await successor.close();
		}
		assert.deepEqual(t.reported.slice(0, 6), ["ready a", "runs a", "exited a", "ready a", "exited a", "ready a"]);
		const [first, skip, exit, second, secondExit, third] = t.incarnations;
		assert.equal(skip, first);
		assert.equal(exit, first);
		assert.equal(secondExit, second);
		assert.ok(first! < second! && second! < third!, JSON.stringify(t.incarnations));
	});

	it("reports the exit of a worker that never said it was ready", async () => {
		await t.runner.start(Session({ session: A }), context);
		const worker = await t.standIn();
		await worker.next();
		worker.say("exit");
		await eventually(
			() => t.reported,
			(reported) => reported.includes("exited a"),
		);
		assert.deepEqual(t.reported, ["exited a"]);
	});
});

describe("the local runner's rollouts", () => {
	let t: Rig;
	beforeEach(async () => {
		t = await rig();
	});
	afterEach(() => t.close());

	it("tells a worker the plugins excluded on purpose at its start and when a rollout finds them changed, no reload", async () => {
		t.excluded = [ids.plugin("acme.board")];
		const { worker } = await ready(t);
		worker.say("excluded");
		assert.deepEqual(await worker.next(), { event: "started-excluded", scripts: "acme.board" });
		t.excluded = [ids.plugin("acme.board"), ids.plugin("acme.pins")];
		assert.deepEqual(await rollout(t), [], "the scripts it runs: nothing reloads");
		assert.deepEqual(await worker.next(), { event: "excluded", scripts: "acme.board,acme.pins" });
	});

	it("an apply during a worker's start reaches it once it is ready, with the new scripts", async () => {
		await t.runner.start(Session({ session: A }), context);
		const worker = await t.standIn();
		assert.deepEqual(await worker.next(), { event: "start", scripts: "1" });
		t.scripts = async () => scriptsOf("2");
		const applied = rollout(t);
		// A turn: a reload shipped at once would reach the worker before its `ready`.
		await new Promise((resolve) => setImmediate(resolve));
		worker.say("ready");
		assert.deepEqual(await applied, [{ kind: "reloaded", host: "a" }]);
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "2" });
		// It runs the new scripts now: the next apply has nothing to ship.
		assert.deepEqual(await rollout(t), []);
	});

	it("an apply while a start has read the scripts but not forked yet reaches its worker (Sol B1, Astra B2)", async () => {
		const read = Promise.withResolvers<void>();
		const old = Promise.withResolvers<readonly PluginScript[]>();
		t.scripts = () => {
			read.resolve();
			return old.promise;
		};
		const started = t.runner.start(Session({ session: A }), context);
		await read.promise;
		t.scripts = async () => scriptsOf("2");
		const applied = rollout(t);
		old.resolve(scriptsOf("1"));
		await started;
		const worker = await t.standIn();
		assert.deepEqual(await worker.next(), { event: "start", scripts: "1" });
		worker.say("ready");
		assert.deepEqual(await applied, [{ kind: "reloaded", host: "a" }]);
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "2" });
	});

	it("an apply back to what the worker runs, behind a change not answered yet, ships again (Astra B3)", async () => {
		await t.runner.start(Session({ session: A }), context);
		const worker = await t.standIn();
		await worker.next();
		t.scripts = async () => scriptsOf("2");
		const change = rollout(t);
		t.scripts = async () => scriptsOf("1");
		const revert = rollout(t);
		worker.say("ready");
		assert.deepEqual(await change, [{ kind: "reloaded", host: "a" }]);
		assert.deepEqual(await revert, [{ kind: "reloaded", host: "a" }]);
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "2" });
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "1" });
	});

	it("two reloads the worker's exit interrupts both settle", async () => {
		const { worker } = await ready(t);
		worker.say("mute");
		assert.deepEqual(await worker.next(), { event: "mute", scripts: "" });
		t.scripts = async () => scriptsOf("2");
		const first = rollout(t);
		t.scripts = async () => scriptsOf("3");
		const second = rollout(t);
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "2" });
		worker.say("exit");
		for (const applied of [first, second]) assert.deepEqual(await applied, [{ kind: "failed", host: "a" }]);
		assert.equal(t.runner.state()[A]?.status, "failed");
	});

	it("a reload queued during the start settles when the worker exits before it is ready", async () => {
		await t.runner.start(Session({ session: A }), context);
		const worker = await t.standIn();
		await worker.next();
		t.scripts = async () => scriptsOf("2");
		const applied = rollout(t);
		worker.say("exit");
		assert.deepEqual(await applied, [{ kind: "failed", host: "a" }]);
	});

	// Astra B2 and Opus S1, review round 3: after a reload in which one plugin failed, the worker ran neither set, but
	// the runner kept the old one as shipped, so an apply back to it shipped nothing and left the new code running.
	it("after a reload in part, ships a revert and skips exactly what the worker runs: a failed plugin keeps its old script", async () => {
		t.scripts = async () => scriptsWith({ p: "1", q: "1" });
		const { worker } = await ready(t);
		worker.say("failing");
		assert.deepEqual(await worker.next(), { event: "failing", scripts: "" });
		t.scripts = async () => scriptsWith({ p: "2", q: "2" });
		assert.deepEqual(await rollout(t), [{ kind: "reloaded", host: "a" }]);
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "2,2" });
		// It runs p@2 and, q failing there, q@1.
		t.scripts = async () => scriptsWith({ p: "2", q: "1" });
		assert.deepEqual(await rollout(t), [], "what it runs ships nothing");
		t.scripts = async () => scriptsWith({ p: "1", q: "1" });
		assert.deepEqual(await rollout(t), [{ kind: "reloaded", host: "a" }]);
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "1,1" });
	});

	// As Chord's workers decide it: a rollout decides a starting worker from the set it was
	// started with, so an apply waits for no `ready`; a plugin that then fails at the start is shipped by the next apply.
	it("an apply of the start's set while the worker starts ships nothing at once; a plugin failing at the start ships next", async () => {
		t.scripts = async () => scriptsWith({ p: "1", q: "1" });
		await t.runner.start(Session({ session: A }), context);
		const worker = await t.standIn();
		await worker.next();
		worker.say("failing");
		assert.deepEqual(await worker.next(), { event: "failing", scripts: "" });
		assert.deepEqual(await rollout(t), [], "the start's set: nothing to ship, no wait for ready");
		worker.say("ready");
		await stateOf(t.runner, A, (status) => status === "running");
		assert.deepEqual(await rollout(t), [{ kind: "reloaded", host: "a" }]);
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "1,1" });
		assert.deepEqual(await rollout(t), [], "both loaded now");
	});

	// ERNDL-1196 / ERNDL-1296: what a worker runs after a reload that threw is what it says it runs (`PluginRuntime.runs`
	// with `reload_failed`), never a guess: a rollout back to it ships nothing, the set it threw on ships again.
	it("a plugin that failed at the start runs nothing: the same set ships again; after a reload that threw, what it says it runs decides", async () => {
		t.scripts = async () => scriptsWith({ p: "1", q: "1" });
		await t.runner.start(Session({ session: A }), context);
		const worker = await t.standIn();
		await worker.next();
		worker.say("failing");
		assert.deepEqual(await worker.next(), { event: "failing", scripts: "" });
		worker.say("ready");
		await stateOf(t.runner, A, (status) => status === "running");
		assert.deepEqual(await rollout(t), [{ kind: "reloaded", host: "a" }]);
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "1,1" });
		assert.deepEqual(await rollout(t), [], "both loaded now");
		worker.say("throwing");
		assert.deepEqual(await worker.next(), { event: "throwing", scripts: "" });
		t.scripts = async () => scriptsWith({ p: "2", q: "2" });
		assert.deepEqual(await rollout(t), [{ kind: "failed", host: "a" }]);
		await worker.next();
		// The reload threw after it applied p@2 (the stand-in applies its first plugin): it says it runs p@2, q@1.
		t.scripts = async () => scriptsWith({ p: "2", q: "1" });
		assert.deepEqual(await rollout(t), [], "what it says it runs ships nothing");
		t.scripts = async () => scriptsWith({ p: "1", q: "1" });
		assert.deepEqual(await rollout(t), [{ kind: "reloaded", host: "a" }]);
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "1,1" });
	});

	// Fable M2 and Astra M3, ERNDL-1295 review round 1: a worker kept the whole set it was started with (each plugin's
	// built script and source map) for its life, though only `ready` read it.
	it("a worker keeps nothing of the set it was started with but its digests: the builds go once nothing else holds them", async () => {
		let built: WeakRef<object> | undefined;
		t.scripts = async () => {
			const scripts = scriptsOf("1");
			built = new WeakRef(scripts[0]?.built ?? assert.fail("no script"));
			return scripts;
		};
		const { worker } = await ready(t);
		t.scripts = async () => scriptsOf("2");
		assert.deepEqual(await rollout(t), [{ kind: "reloaded", host: "a" }]);
		await worker.next();
		assert.ok(built !== undefined && (await collected([built])), "the start's build is still held");
	});

	// Astra M3, ERNDL-1295 review round 1: the reload queue kept the last reload's whole result until the next one.
	it("keeps no reload's result once its caller let go of it, also after an apply with nothing to ship", async () => {
		const { worker } = await ready(t);
		t.scripts = async () => scriptsOf("2");
		const result = new WeakRef((await t.runner.reload(context)).hosts[0] ?? assert.fail("nothing shipped"));
		await worker.next();
		assert.deepEqual(await rollout(t), []);
		assert.ok(await collected([result]), "the shipped reload's result is still held");
	});

	// Opus S4 and Fable S3, review round 3: no test pinned that an apply ends a crash's failure (ERNDL-954).
	it("clears a crashed session's failure: the route resolves it again and the next start forks", async () => {
		const { worker } = await ready(t);
		worker.say("exit");
		await stateOf(t.runner, A, (status) => status === "failed");
		await assert.rejects(
			t.runner.start(Session({ session: A }), context),
			/runner: session a: worker exited \(code 1\)/,
		);
		assert.deepEqual(await rollout(t), []);
		// Recovered, not retried: a stop asked after the crash would stay in force (Astra M1, ERNDL-1295 round 1).
		assert.deepEqual(t.route, ["recover a: none"]);
		await t.runner.start(Session({ session: A }), context);
		assert.deepEqual(await (await t.standIn()).next(), { event: "start", scripts: "1" });
	});

	// Opus S4, review round 3: a rollout waits for a start under way to fork; one whose start failed must not wait.
	it("a rollout during a start whose script read fails settles, with nothing to ship", async () => {
		const read = Promise.withResolvers<void>();
		const failing = Promise.withResolvers<readonly PluginScript[]>();
		t.scripts = () => {
			read.resolve();
			return failing.promise;
		};
		const started = t.runner.start(Session({ session: A }), context);
		await read.promise;
		t.scripts = async () => scriptsOf("2");
		const applied = rollout(t);
		failing.reject(new Error("the build failed"));
		await assert.rejects(started, /the build failed/);
		assert.equal(await settledSoon(applied), true, "the rollout does not wait for a start that forked nothing");
		assert.deepEqual(await applied, []);
	});

	// Astra S5, review round 3: each rollout left an abort listener on its context until that context ended.
	it("leaves no abort listener on the apply's context", async () => {
		await ready(t);
		const controller = new AbortController();
		const cancellable: Context = {
			abortSignal: controller.signal,
			telemetry: context.telemetry,
			value: () => undefined,
			toString: () => "a cancellable apply",
		};
		for (const digest of ["2", "3", "4"]) {
			t.scripts = async () => scriptsOf(digest);
			await t.runner.reload(cancellable);
		}
		for (let i = 0; i < 3; i++) await t.runner.reload(cancellable);
		assert.deepEqual(getEventListeners(controller.signal, "abort"), []);
	});
});

describe("the local runner's worker processes", () => {
	let t: Rig;
	beforeEach(async () => {
		t = await rig();
	});
	afterEach(() => t.close());

	it("start with Node's compile cache in the Pi's cache directory", async () => {
		const { worker } = await ready(t);
		worker.say("cache");
		assert.deepEqual(
			await worker.next(),
			{ event: "cache", scripts: join(t.runtime.cacheDir, "workers") },
			"the workers' compile cache is in the Pi's cache directory",
		);
	});
});

describe("the local runner's stops and exits", () => {
	let t: Rig;
	beforeEach(async () => {
		t = await rig();
	});
	afterEach(async () => {
		mock.restoreAll();
		mock.timers.reset();
		await t.close();
	});

	// Astra, push 4 round 2: an empty id named `workers/` itself.
	it("removes one session's workers' directory, refusing an id that names no session's before it stops anything", async () => {
		const workers = join(t.runtime.dataDir, "workers");
		await mkdir(join(workers, "kept"), { recursive: true });
		await mkdir(join(workers, "gone"), { recursive: true });
		await mkdir(join(workers, "not a session"), { recursive: true });
		for (const id of ["", ".", "..", "a/b", "../kept", "kept/.."]) {
			// Texts that are no session's id: the refusal this case pins.
			await assert.rejects(t.runner.remove(ids.session(id), context), /is no session id/, JSON.stringify(id));
		}
		assert.deepEqual(t.route, [], "nothing was stopped (the route never suspended)");
		assert.deepEqual((await t.runner.stored(context)).toSorted(), ["gone", "kept"], "only session ids are listed");
		await t.runner.remove(ids.session("gone"), context);
		assert.deepEqual((await readdir(workers)).toSorted(), ["kept", "not a session"]);
		assert.deepEqual(t.route, ["suspend gone: none"]);
	});

	it("refuses a listing and a removal whose context aborted, before it stops or deletes anything", async () => {
		const workers = join(t.runtime.dataDir, "workers");
		await mkdir(join(workers, "kept"), { recursive: true });
		const { context: aborted, cancel } = withCancel(context);
		cancel(new Error("test: the caller left"));
		await assert.rejects(t.runner.stored(aborted), /the caller left/);
		await assert.rejects(t.runner.remove(ids.session("kept"), aborted), /the caller left/);
		assert.deepEqual(t.route, [], "nothing was stopped");
		assert.deepEqual(await readdir(workers), ["kept"]);
	});

	// Astra, ERNDL-1250 core round 4: an aborted listing waited for a busy file system thread.
	it("lets a listing's caller go at the abort while the file system is busy", async () => {
		await mkdir(join(t.runtime.dataDir, "workers"), { recursive: true });
		// Every thread of libuv's pool held by an open of a FIFO with no writer: the listing's read waits behind them.
		const threads = Number(process.env.UV_THREADPOOL_SIZE ?? 4);
		const fifos = Array.from({ length: threads }, (_, i) => join(t.runtime.dataDir, `fifo-${i}`));
		for (const fifo of fifos) execFileSync("mkfifo", [fifo]);
		const opens = fifos.map((fifo) => open(fifo, constants.O_RDONLY));
		try {
			const { context: own, cancel } = withCancel(context);
			const listing = t.runner.stored(own);
			cancel(new Error("test: the pass was abandoned"));
			assert.equal(await settledSoon(listing), true, "the aborted listing waited for the file system");
			await assert.rejects(listing, /the pass was abandoned/);
		} finally {
			// A writer each lets the opens finish, and the pool goes on.
			const writers = fifos.map((fifo) => openSync(fifo, constants.O_RDWR));
			for (const handle of await Promise.all(opens)) await handle.close();
			for (const writer of writers) closeSync(writer);
		}
	});

	// Astra, ERNDL-1250 core round 4: a cancel during the stop waited for the old worker's drain, then deleted.
	it("lets its caller go at the abort while the worker's stop drains, and deletes nothing after it", async () => {
		await mkdir(join(t.runtime.dataDir, "workers", "a"), { recursive: true });
		await ready(t, A);
		const drained = Promise.withResolvers<void>();
		const draining = Promise.withResolvers<void>();
		t.settled = () => {
			draining.resolve();
			return drained.promise;
		};
		try {
			const { context: own, cancel } = withCancel(context);
			const removing = t.runner.remove(A, own);
			await draining.promise;
			cancel(new Error("test: the pass was abandoned"));
			const left = await settledSoon(removing);
			drained.resolve();
			await assert.rejects(removing, /the pass was abandoned/);
			assert.ok(left, "the aborted removal waited for the old worker's drain");
			// The worker exited: the removal's stop answered and its deletion step is queued; a stop queued now runs after it.
			await eventually(
				() => t.reported,
				(reported) => reported.includes("exited a"),
			);
			await t.runner.stop(A);
			assert.ok((await readdir(join(t.runtime.dataDir, "workers"))).includes("a"));
		} finally {
			drained.resolve();
		}
	});

	// Astra, ERNDL-1250 core round 4: a cancel right after the call, the stop of a session with no worker answering,
	// still deleted.
	it("deletes nothing when the abort comes right after the call, before its deletion began", async () => {
		const workers = join(t.runtime.dataDir, "workers");
		await mkdir(join(workers, "kept"), { recursive: true });
		const { context: own, cancel } = withCancel(context);
		const removing = t.runner.remove(ids.session("kept"), own);
		// Before the deletion's step runs: `stop` of an id with no worker is still answering.
		queueMicrotask(() => cancel(new Error("test: the pass was abandoned")));
		const result = await removing.then(
			() => "resolved",
			() => "rejected",
		);
		assert.deepEqual([result, await readdir(workers)], ["rejected", ["kept"]]);
	});

	it("an exit counts once the server's store settled, its link closed first; the next start forks only then (Sol S2, S6)", async () => {
		const { worker, link } = await ready(t);
		const store = Promise.withResolvers<void>();
		t.settled = () => store.promise;
		let closed = false;
		link.onClose(() => {
			closed = true;
		});
		// A process of its own keeps the worker's channel open: only the runner's close of the link ends it.
		worker.say("orphan");
		const orphan = Number((await worker.next()).scripts);
		try {
			await eventually(
				() => closed,
				(done) => done,
			);
			assert.equal(t.runner.state()[A]?.status, "stopping", "not gone while the store has not settled");
			const next = t.runner.start(Session({ session: A }), context);
			assert.equal(await settledSoon(next), false, "the next start waits for the exit to count");
			store.resolve();
			await next;
			assert.deepEqual(await (await t.standIn()).next(), { event: "start", scripts: "1" });
		} finally {
			store.resolve();
			process.kill(orphan, "SIGKILL");
		}
	});

	it("a stop suspends the session before its worker stops, so its holders do not start it again", async () => {
		await ready(t);
		await t.runner.stop(A);
		// Before the worker stops, against the start the route may not have settled (the base holds it): the route
		// resolves the session again only if a retry lifts the stop meanwhile.
		assert.deepEqual(t.route, ["suspend a: running", "recover a: running"]);
		assert.deepEqual(t.runner.state(), {});
		t.runner.retry(A);
		assert.deepEqual(t.route, ["suspend a: running", "recover a: running", "retry a: none"]);
	});

	// ERNDL-1293: the route refuses the link of a session stopped while its worker started (still suspended when the
	// start returned), and tells the runner before it closes the link.
	it("a refused link stops its worker cleanly: no crash, no failure", async () => {
		const started = await t.runner.start(Session({ session: A }), context);
		await t.standIn();
		assert.equal(t.runner.state()[A]?.status, "starting");
		started.refused();
		started.link.close();
		await stateOf(t.runner, A, (status) => status === undefined);
		assert.deepEqual(t.runner.state(), {});
	});

	// Opus S3 and Fable S1, review round 3: the case waited for the link's close, which the IPC disconnect brings before
	// the exit: under load the stop came before the exit was seen and armed the kill.
	it("a stop after the worker exited, while its exit has not counted, arms no kill (Astra S3)", async () => {
		const { worker } = await ready(t);
		const pid = pidOf(t.runner, A);
		const store = Promise.withResolvers<void>();
		// The exit is seen: the runner waits for the store right after it took the exit.
		const exited = Promise.withResolvers<void>();
		t.settled = () => {
			exited.resolve();
			return store.promise;
		};
		try {
			worker.say("exit");
			await exited.promise;
			const kill = mock.method(process, "kill");
			mock.timers.enable({ apis: ["setTimeout"] });
			const stopped = t.runner.stop(A);
			mock.timers.tick(GRACE_MS * 2);
			assert.deepEqual(
				kill.mock.calls.filter(({ arguments: [target] }) => target === -pid),
				[],
				"no kill of a process that exited",
			);
			store.resolve();
			await stopped;
		} finally {
			store.resolve();
		}
	});

	// Fable S2, review round 3: a worker that said `closed` and then hung kept its session's next start waiting for ever.
	it("a worker that said it leaves but stays is killed after the grace, and its session starts again (Astra S7)", async () => {
		const { worker } = await ready(t);
		const pid = pidOf(t.runner, A);
		const kill = mock.method(process, "kill");
		mock.timers.enable({ apis: ["setTimeout"] });
		worker.say("linger");
		while (t.runner.state()[A]?.status !== "stopping") await new Promise((resolve) => setImmediate(resolve));
		const next = t.runner.start(Session({ session: A }), context);
		mock.timers.tick(GRACE_MS);
		assert.equal(kill.mock.calls.filter(({ arguments: [target] }) => target === -pid).length, 1);
		mock.timers.reset();
		await next;
		assert.deepEqual(await (await t.standIn()).next(), { event: "start", scripts: "1" });
	});

	// Astra B4, review round 3: a worker whose close failed still exited 0 after saying `closed`, a clean exit.
	it("a worker that said it leaves and exits non-zero (its close failed) crashed", async () => {
		const { worker } = await ready(t);
		worker.say("unclosed");
		assert.deepEqual(await stateOf(t.runner, A, (status) => status === "failed"), {
			status: "failed",
			reason: "exited (code 1)",
		});
	});

	it("a worker that exited by itself leaves nothing of it behind", async () => {
		const link = new WeakRef((await t.runner.start(Session({ session: A }), context)).link);
		const worker = await t.standIn();
		worker.say("ready");
		worker.say("idle");
		await stateOf(t.runner, A, (status) => status === undefined);
		assert.ok(await collected([link]), "the link is not kept by the session's queue");
	});

	// Astra B1, review round 3: `pi-roam stop` kills the workers of a server that does not stop, by these pids.
	it("lists the pid of every worker process not exited: running, leaving, also while it closes; none once exited", async () => {
		const a = await ready(t, A);
		const b = await ready(t, B);
		const [pa, pb] = [pidOf(t.runner, A), pidOf(t.runner, B)];
		assert.deepEqual([...t.runner.pids()].sort(), [pa, pb].sort());
		const store = Promise.withResolvers<void>();
		const exited = Promise.withResolvers<void>();
		t.settled = () => {
			exited.resolve();
			return store.promise;
		};
		try {
			a.worker.say("exit");
			await exited.promise;
			assert.deepEqual(t.runner.pids(), [pb], "an exited worker is no longer listed, before its exit counts");
		} finally {
			store.resolve();
		}
		t.settled = async () => {};
		b.worker.say("stubborn");
		mock.timers.enable({ apis: ["setTimeout"] });
		const closing = t.runner.close();
		assert.deepEqual(t.runner.pids(), [pb], "a closing runner's worker that has not exited");
		mock.timers.tick(GRACE_MS);
		await closing;
		assert.deepEqual(t.runner.pids(), []);
	});
});

describe("the local runner and a lost link", () => {
	let t: Rig;
	beforeEach(async () => {
		t = await rig();
	});
	afterEach(async () => {
		mock.restoreAll();
		mock.timers.reset();
		await t.close();
	});

	// The route's heartbeat (or a protocol error) closes the link of a worker that stalls: its session starts again.
	it("a running worker whose link the server closes exits as a lost link: no failure, its next start forks", async () => {
		const { link } = await ready(t);
		link.close();
		await ready(t);
	});

	it("a worker deaf to the server's close of its link is killed after the grace, a lost link", async () => {
		const { worker, link } = await ready(t);
		const pid = pidOf(t.runner, A);
		worker.say("stubborn");
		assert.deepEqual(await worker.next(), { event: "stubborn", scripts: "" });
		const kill = mock.method(process, "kill");
		mock.timers.enable({ apis: ["setTimeout"] });
		link.close();
		mock.timers.tick(GRACE_MS);
		assert.equal(kill.mock.calls.filter(({ arguments: [target] }) => target === -pid).length, 1);
		mock.timers.reset();
		kill.mock.restore();
		process.kill(pid, "SIGKILL");
		await ready(t);
	});

	// A server that stalls past the worker's heartbeat: the worker closes its link, closes and exits 0.
	it("a running worker that closes its link and exits 0 exits as a lost link: its next start forks", async () => {
		const { worker } = await ready(t);
		worker.say("unlink");
		await ready(t);
	});

	it("a worker that closes its link, then exits non-zero, crashed", async () => {
		const { worker, link } = await ready(t);
		const closed = Promise.withResolvers<void>();
		link.onClose(() => closed.resolve());
		worker.say("drop");
		await closed.promise;
		worker.say("exit");
		assert.deepEqual(await stateOf(t.runner, A, (status) => status === "failed"), {
			status: "failed",
			reason: "exited (code 1)",
		});
	});

	it("a worker whose link the server closes before it is ready fails its start, the lost link its reason", async () => {
		const { link } = await t.runner.start(Session({ session: A }), context);
		await (await t.standIn()).next();
		link.close();
		assert.deepEqual(await stateOf(t.runner, A, (status) => status === "failed"), {
			status: "failed",
			reason: "its link was lost (closed by the server)",
		});
	});

	// Chord's workers' rule: a worker that loses every link fails its session instead of restarting in a loop. The minute
	// is measured on the monotonic clock: on a stalled server the timer that clears a recovery runs late.
	it("a second lost link within a minute of the recovery fails the session, the reason named; one a minute later recovers, its clearing timer run or not", async () => {
		// Whole milliseconds: a fraction would make a minute's difference a hair short of it.
		let now = 0;
		mock.method(performance, "now", () => now);
		(await ready(t)).link.close();
		const second = await ready(t);
		now += RECOVERY_MS;
		second.link.close();
		const third = await ready(t);
		now += RECOVERY_MS - 1;
		third.link.close();
		await assert.rejects(
			t.runner.start(Session({ session: A }), context),
			/worker lost its link \(closed by the server\) again within 60 s of the last$/,
		);
		assert.deepEqual(t.runner.state(), {
			[A]: { status: "failed", reason: "lost its link (closed by the server) again within 60 s of the last" },
		});
	});

	it("a rollout a lost link interrupts lists its host failed with the reason, though its session starts again", async () => {
		const { worker } = await ready(t);
		worker.say("mute");
		assert.deepEqual(await worker.next(), { event: "mute", scripts: "" });
		t.scripts = async () => scriptsOf("2");
		const applied = t.runner.reload(context);
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "2" });
		worker.say("unlink");
		const { hosts } = await applied;
		assert.deepEqual(
			hosts.map((host) => (host.kind === "failed" ? { kind: host.kind, error: String(host.error) } : host)),
			[{ kind: "failed", error: "ChordError: runner: lost its link (closed by the worker)" }],
		);
		await ready(t);
	});

	// A server's close stops its workers, also one whose loss the runner hears once it closes: nothing is armed for the
	// runner it retires (no timer keeping it, no "forks again").
	it("a lost link the runner hears once it closes arms nothing that keeps the runner", async () => {
		const store = Promise.withResolvers<void>();
		const exited = Promise.withResolvers<void>();
		t.settled = () => {
			exited.resolve();
			return store.promise;
		};
		// A runner of the case's own: the rig keeps its own until the case ends.
		let runner: LocalRunner | undefined = new LocalRunner(() => t.runtime);
		(await ready(t, A, runner)).worker.say("unlink");
		await exited.promise;
		const closing = runner.close();
		store.resolve();
		await closing;
		const closed = new WeakRef(runner);
		runner = undefined;
		assert.ok(await collected([closed]), "the closed runner is kept");
	});

	// A server's close ends the workers' links and the runner's object in one step, then closes the natives one by one: a
	// worker whose link it ended may exit before the runner's close. That exit is the close's, never a lost link.
	it("a lost link heard after the runner's end, before its close, is the close's: nothing reported, nothing armed", async () => {
		const lines: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => void lines.push(args.map(String).join(" ")));
		const exited = Promise.withResolvers<void>();
		t.settled = async () => exited.resolve();
		const { link } = await ready(t);
		const end = new AbortController();
		t.runner.endsWith(end.signal);
		end.abort();
		await assert.rejects(t.runner.start(Session({ session: B }), context), /runner: closed/);
		link.close();
		await exited.promise;
		// The exit counts in the microtasks after the store settled: all run before the next turn.
		await new Promise((resolve) => setImmediate(resolve));
		// `#lost` reports whenever it arms a recovery: no line, nothing armed.
		assert.deepEqual(lines, [], "nothing reported");
		assert.deepEqual(t.runner.state(), {}, "no failure");
		await t.runner.close();
		assert.deepEqual(lines, [], "nothing reported at the close");
	});

	// A server's close ends the route's context, each start's, before it closes the workers' links: that close is a stop,
	// before `ready` too, and a worker's own close failing (a non-zero exit) is still a crash.
	it("a link the server closes after the start's context ended is a stop, starting or running: nothing reported, no failure", async () => {
		const lines: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => void lines.push(args.map(String).join(" ")));
		for (const session of [A, B]) {
			const { context: start, cancel } = withCancel(context);
			const { link } = await t.runner.start(Session({ session }), start);
			const worker = await t.standIn();
			await worker.next();
			if (session === B) {
				worker.say("ready");
				await stateOf(t.runner, session, (status) => status === "running");
			}
			cancel();
			link.close();
			// Its exit counted: no worker, or a failure.
			await stateOf(t.runner, session, (status) => status === undefined || status === "failed");
		}
		assert.deepEqual(lines, [], "nothing reported");
		assert.deepEqual(t.runner.state(), {}, "no failure");
	});

	// clean-runner round 6 (Opus M1): a server's close closes the links before the runner stops its workers; the stop
	// that follows must count, not be swallowed by the kill the lost link armed.
	it("a stop after the server closed the link is that stop: the worker's exit is clean", async () => {
		const { worker, link } = await ready(t);
		worker.say("stubborn");
		assert.deepEqual(await worker.next(), { event: "stubborn", scripts: "" });
		mock.timers.enable({ apis: ["setTimeout"] });
		link.close();
		const stopped = t.runner.stop(A);
		assert.equal(t.runner.state()[A]?.status, "stopping");
		// The one grace the lost link armed kills it; the stop asked before that makes the kill its stop.
		mock.timers.tick(GRACE_MS);
		mock.timers.reset();
		await stopped;
		assert.deepEqual(t.runner.state(), {}, "no failure");
	});

	// clean-runner round 6 (Astra M2): a worker that dropped its IPC channel and hung stayed listed as running, and a
	// start queued behind it waited for ever.
	it("a worker that closes its link and lives on is killed after the grace, and a start queued behind it forks", async () => {
		const { worker, link } = await ready(t);
		const pid = pidOf(t.runner, A);
		const closed = Promise.withResolvers<void>();
		link.onClose(() => closed.resolve());
		const kill = mock.method(process, "kill");
		mock.timers.enable({ apis: ["setTimeout"] });
		worker.say("drop");
		await closed.promise;
		assert.ok(t.runner.pids().includes(pid), "it lives on");
		const next = t.runner.start(Session({ session: A }), context);
		mock.timers.tick(GRACE_MS);
		assert.equal(kill.mock.calls.filter(({ arguments: [target] }) => target === -pid).length, 1);
		mock.timers.reset();
		kill.mock.restore();
		process.kill(pid, "SIGKILL");
		// A lost link: the start queued behind it forks the session's next worker.
		await next;
		assert.deepEqual((await (await t.standIn()).next()).event, "start");
	});

	// clean-runner round 6 (Astra M1): the exit's cleanup closed the link before it marked the exit, and a close told
	// then armed a kill of a process group that may belong to another process by then. A process of the worker's own
	// keeps its channel open, so the exit, not the channel's close, comes first, as with a link-adapting bridge.
	it("an exit with its channel still open arms no kill, nor does a close of the link after it", async () => {
		const { worker, link } = await ready(t);
		const pid = pidOf(t.runner, A);
		const store = Promise.withResolvers<void>();
		const exited = Promise.withResolvers<void>();
		t.settled = () => {
			exited.resolve();
			return store.promise;
		};
		const kill = mock.method(process, "kill");
		// Before the exit: a kill its cleanup armed would be on these timers.
		mock.timers.enable({ apis: ["setTimeout"] });
		worker.say("vanish");
		const orphan = Number((await worker.next()).scripts);
		try {
			await exited.promise;
			const atExit = kill.mock.calls.filter(({ arguments: [target] }) => target === -pid).length;
			link.close();
			mock.timers.tick(GRACE_MS * 2);
			assert.equal(
				kill.mock.calls.filter(({ arguments: [target] }) => target === -pid).length,
				atExit,
				"no kill after the exit's own",
			);
		} finally {
			store.resolve();
			kill.mock.restore();
			process.kill(orphan, "SIGKILL");
		}
	});
});

describe("the local runner's close", () => {
	let t: Rig;
	beforeEach(async () => {
		t = await rig();
	});
	afterEach(async () => {
		mock.timers.reset();
		await t.close();
	});

	it("a close while a start waits for the scripts forks nothing and does not wait for that start", async () => {
		const asked = Promise.withResolvers<void>();
		const scripts = Promise.withResolvers<readonly PluginScript[]>();
		t.scripts = () => {
			asked.resolve();
			return scripts.promise;
		};
		const started = t.runner.start(Session({ session: A }), context);
		await asked.promise;
		await t.runner.close();
		scripts.resolve(scriptsOf("1"));
		await assert.rejects(started, /runner: closed/);
		assert.deepEqual(t.runner.state(), {});
		await assert.rejects(t.runner.start(Session({ session: B }), context), /runner: closed/);
	});

	it("a close stops a worker that no longer answers while a start waits for its exit, and forks nothing (Sol B2, Astra S7)", async () => {
		const { worker } = await ready(t);
		worker.say("stubborn");
		// As the route resolves again after it lost the worker's link: the start waits for that worker's exit.
		const replacement = t.runner.start(Session({ session: A }), context);
		replacement.catch(() => {});
		await new Promise((resolve) => setImmediate(resolve));
		mock.timers.enable({ apis: ["setTimeout"] });
		const closing = t.runner.close();
		mock.timers.tick(GRACE_MS);
		await closing;
		await assert.rejects(replacement, /runner: closed/);
		assert.deepEqual(t.runner.state(), {});
	});

	// Astra must 1, ERNDL-1295 round 2: a session failed here lost its failure with the runner, and nobody recovered it.
	it("a close has the route recover a session that crashed here, for the next runner", async () => {
		const { worker } = await ready(t);
		worker.say("exit");
		await stateOf(t.runner, A, (status) => status === "failed");
		await t.runner.close();
		// Asked while this runner still lists the failure: the route resolves it again on the next runner.
		assert.deepEqual(t.route, ["recover a: failed"]);
	});

	// Astra M1, ERNDL-1295 round 1: the close retried the route, which lifted a stop in force.
	it("a close stops a worker not ready yet and has the route recover its session for the next runner, a stop kept", async () => {
		await t.runner.start(Session({ session: A }), context);
		await (await t.standIn()).next();
		await t.runner.close();
		// Asked before the stop: held by the base against the start the route has not settled.
		assert.deepEqual(t.route, ["recover a: starting"]);
	});
});

describe("the local runner with the real worker", () => {
	let t: Rig;
	beforeEach(async () => {
		t = await rig(WORKER);
		t.scripts = async () => [];
	});
	afterEach(async () => {
		mock.restoreAll();
		mock.timers.reset();
		await t.close();
	});

	it("stops every worker it runs when it closes, and none of them counts as failed", async () => {
		for (const session of [A, B]) await t.runner.start(Session({ session }), context);
		const pids: number[] = [];
		for (const session of [A, B]) {
			const state = await stateOf(t.runner, session, (status) => status === "running");
			pids.push(state?.status === "running" ? state.pid : assert.fail(JSON.stringify(state)));
		}
		await t.runner.close();
		assert.deepEqual(t.runner.state(), {});
		for (const pid of pids) assert.throws(() => process.kill(pid, 0), "the worker process is gone");
	});

	// Node disconnects a channel only once the message it began to read arrived whole: a worker whose own host closed
	// its link (its heartbeat; here a protocol error) while a stalled server left a message half written got no
	// `disconnect`, and lived on. The fixture's worker gets none either.
	it("a worker whose own host closes its link exits though no disconnect comes: a lost link", async () => {
		t.scripts = async () => only(await workerScripts(WORKERS, context), "silent-channel");
		const { link } = await t.runner.start(Session({ session: A }), context);
		await stateOf(t.runner, A, (status) => status === "running");
		// No frame: the worker's host closes the link.
		link.send(new Uint8Array([0xff, 0xff, 0xff, 0xff]));
		await stateOf(t.runner, A, (status) => status === undefined);
		assert.deepEqual(t.runner.state(), {}, "a lost link: no failure");
	});

	it("a session's next worker waits for the previous one's lock, and says so when it times out (D2, Opus N4)", async () => {
		await t.runner.start(Session({ session: A }), context);
		await stateOf(t.runner, A, (status) => status === "running");
		// A successor on the same data directory, as after a server's crash: the first runner's worker still runs.
		const successor = new LocalRunner(() => t.runtime);
		const next = new LocalRunner(() => t.runtime);
		try {
			// Before the fork: its start timer is on these timers.
			mock.timers.enable({ apis: ["setTimeout"] });
			await successor.start(Session({ session: A }), context);
			// Turns, not timers (they are mocked): it forked and waits for the lock.
			await turnsUntil(() => successor.state()[A]?.status === "starting");
			assert.deepEqual(Object.keys(successor.state()[A] ?? {}).sort(), ["pid", "status", "waiting"]);
			mock.timers.tick(START_MS);
			mock.timers.reset();
			const failed = await stateOf(successor, A, (status) => status === "failed");
			assert.match(
				failed?.status === "failed" ? failed.reason : "",
				/^did not start within 60 s: the session's previous worker still holds the session's lock/,
			);
			await next.start(Session({ session: A }), context);
			await t.runner.stop(A);
			await stateOf(next, A, (status) => status === "running");
		} finally {
			mock.timers.reset();
			await successor.close();
			await next.close();
		}
	});

	// Astra B4, review round 3: taking the lock after the store opened passed every test, two workers on one store.
	it("a worker opens no store while its session's lock is held; once it is free, it does", async () => {
		const dir = join(t.runtime.dataDir, "workers", "a");
		const holder = await processLock(`pi-roam-session:${dir}`, context);
		try {
			await t.runner.start(Session({ session: A }), context);
			assert.deepEqual(await eventually(() => readdir(dir)), [], "no store while the lock is held");
			const { pid } = t.runner.state()[A] as { readonly pid: number };
			assert.deepEqual(t.runner.state()[A], { status: "starting", pid, waiting: "lock" });
		} finally {
			await holder.release();
		}
		await stateOf(t.runner, A, (status) => status === "running");
		assert.ok((await readdir(dir)).includes("store.sqlite"));
	});

	it("a worker that holds the session's lock but is not ready in time fails with its start time alone", async () => {
		// A worker plugin that blocks its worker for good while it is evaluated: once the worker took the lock (and said
		// so) and opened its store.
		const frozen = only(await workerScripts(WORKERS, context), "frozen");
		t.scripts = async () => frozen;
		mock.timers.enable({ apis: ["setTimeout"] });
		await t.runner.start(Session({ session: A }), context);
		// Turns, not timers (they are mocked): until the runner read the worker's `locked` (it no longer waits for the lock).
		await turnsUntil(() => {
			const state = t.runner.state()[A];
			return state?.status === "starting" && state.waiting === undefined;
		});
		mock.timers.tick(START_MS);
		mock.timers.reset();
		assert.deepEqual(await stateOf(t.runner, A, (status) => status === "failed"), {
			status: "failed",
			reason: "did not start within 60 s",
		});
	});

	// Astra B4, Opus S4 and Fable S3, review round 3 (Opus round 2 M7): dropping the store's close passed every test.
	it("closes its host, then its store, before it exits: the process stays while its closes run", async () => {
		await gatedWorker(t);
		const stopping = t.runner.stop(A);
		const closing = await Promise.race([t.standIn(), stopping.then(() => undefined)]);
		assert.ok(closing !== undefined, "it exited without closing its host");
		assert.deepEqual(await closing.next(), { event: "closing", scripts: "" });
		assert.equal(t.runner.state()[A]?.status, "stopping", "its exit has not come");
		closing.say("go");
		await stopping;
		assert.deepEqual(t.runner.state(), {}, "a clean exit");
		assert.equal(await storeClosed(t), true, "its store was closed");
	});

	// Astra B4, review round 3: a host's close that threw skipped the store's close and still exited 0.
	it("closes its store also when its host's close fails, then exits non-zero: its session failed", async () => {
		await gatedWorker(t);
		const stopping = t.runner.stop(A);
		const closing = await Promise.race([t.standIn(), stopping.then(() => undefined)]);
		assert.ok(closing !== undefined, "it exited without closing its host");
		assert.deepEqual(await closing.next(), { event: "closing", scripts: "" });
		closing.say("fail");
		await stopping;
		assert.deepEqual(t.runner.state()[A], { status: "failed", reason: "exited (code 1)" });
		assert.equal(await storeClosed(t), true, "its store was closed");
	});

	// The real worker's forced exit (FORCED_EXIT_MS), with its host close held until the process exits.
	it("exits within its forced exit when its close does not finish, before the runner's kill, as a crash (slow)", async () => {
		await gatedWorker(t);
		const began = Date.now();
		const stopping = t.runner.stop(A);
		// The close says it began and is never answered.
		const closing = await t.standIn();
		assert.deepEqual(await closing.next(), { event: "closing", scripts: "" });
		await stopping;
		assert.ok(Date.now() - began < GRACE_MS, `gone after ${Date.now() - began} ms, not killed after the grace`);
		assert.ok(Date.now() - began >= FORCED_EXIT_MS - 100);
		assert.deepEqual(t.runner.state()[A], { status: "failed", reason: "exited (code 1)" });
	});
	it("an ending worker takes no reload while its end's step runs, answering at once: a rollout finds it stopped", async () => {
		const ending = only(await workerScripts(WORKERS, context), "ending");
		t.scripts = async () => ending;
		await t.runner.start(Session({ session: A }), context);
		await stateOf(t.runner, A, (status) => status === "running");
		const worker = await t.standIn();
		assert.deepEqual(await worker.next(), { event: "started", scripts: "" });
		worker.say("end");
		assert.deepEqual(await worker.next(), { event: "ending", scripts: "" });
		// A changed set while it ends (the gated plugin added): the reload reaches the process, which answers that it ends
		// at once, its end's step still running, so the rollout finds it stopped without waiting for its exit.
		const gated = only(await workerScripts(WORKERS, context), "gated");
		t.scripts = async () => [...ending, ...gated];
		const shipping = rollout(t);
		assert.deepEqual(await worker.next(), { event: "reload", scripts: "" });
		assert.deepEqual(await shipping, [{ kind: "stopped", host: "a" }]);
		worker.say("go");
		await eventually(
			() => t.runner.state(),
			(state) => Object.keys(state).length === 0,
		);
		assert.equal(await storeClosed(t), true, "its store was closed");
	});

	// Astra, ERNDL-1250 worker-end rechecks: a reload's close of Durable took the end's step back before its join, then
	// ran under the reload's teardown context, and the runner's idle stop saw the ending worker idle: each stopped the
	// worker before the join, which then exited 1 at the forced exit, its log left. (The native close deadline cutting a
	// caller's wait short is the sessions worker test's linked case, with a short deadline.)
	// The join deliberately outlasts both FORCED_EXIT_MS and this worker's IDLE_MS.
	it("an end during a reload's Durable close waits for its join past the forced exit and the idle time (slow)", async () => {
		const own = await rig(WORKER, IDLE_MS);
		try {
			const built = await workerScripts(fileURLToPath(new URL("../../", import.meta.url)), context, "earendil");
			const fixtures = await workerScripts(WORKERS, context);
			const plugins = [
				...only(built, "runner"),
				...only(built, "harness"),
				...only(fixtures, "joining"),
				...only(fixtures, "ending"),
			];
			own.scripts = async () => plugins;
			await own.runner.start(Session({ session: A }), context);
			await stateOf(own.runner, A, (status) => status === "running");
			const gates = new Map<string, StandIn>();
			for (let i = 0; i < 2; i++) {
				const gate = await own.standIn();
				gates.set((await gate.next()).event, gate);
			}
			const task = gates.get("active") ?? assert.fail("the task's gate");
			const control = gates.get("started") ?? assert.fail("the ending plugin's gate");
			// The harness plugin's code changed (its bytes): the rollout reloads it, and its old object's close of Durable
			// joins the task, which holds its cleanup.
			own.scripts = async () =>
				plugins.map((script) => {
					if (script.plugin.name !== "harness" || script.built.kind !== "script") return script;
					const source = `${script.built.source}\n// a revision\n`;
					const digest = createHash("sha256").update(source).digest("hex");
					return { ...script, built: { ...script.built, source, digest } };
				});
			const shipping = rollout(own);
			assert.equal((await task.next()).event, "cleanup");
			control.say("end");
			assert.equal((await control.next()).event, "ending");
			control.say("go");
			// The join outlasts the worker's forced exit (3 s) and its idle time (1 s): a stop before the join would exit
			// 1 at the forced exit, its log left. Its end waits for the join instead, so the worker still runs.
			await new Promise((resolve) => setTimeout(resolve, FORCED_EXIT_MS + 1500));
			assert.equal(own.runner.state()[A]?.status, "running");
			task.say("go");
			await shipping;
			await stateOf(own.runner, A, (status) => status === undefined);
			assert.equal(await storeClosed(own), true, "a clean exit: its store was closed");
			// Frozen, not ended: the close wrote the task back as pending for the session's next worker.
			const db = new DatabaseSync(join(own.runtime.dataDir, "workers", "a", "store.sqlite"), { readOnly: true });
			try {
				const row = db
					.prepare(`SELECT status FROM "pi.harness.durable:tasks" WHERE kind = ?`)
					.get("roam-runner-test-joining.joining");
				assert.deepEqual({ ...row }, { status: "pending" });
			} finally {
				db.close();
			}
		} finally {
			await own.close();
		}
	});
});

/**
 * Session `a`'s real worker running the gated fixture plugin (`workers/gated`), whose close waits for the test's word.
 */
async function gatedWorker(t: Rig): Promise<void> {
	const gated = only(await workerScripts(WORKERS, context), "gated");
	t.scripts = async () => gated;
	await t.runner.start(Session({ session: A }), context);
	await stateOf(t.runner, A, (status) => status === "running");
}

/**
 * Whether session `a`'s store was closed: its database is there and its write-ahead log is not (SQLite folds the log
 * into the database and removes it when its last connection closes; a process that exits without closing leaves it).
 */
async function storeClosed(t: Rig): Promise<boolean> {
	const files = await readdir(join(t.runtime.dataDir, "workers", "a"));
	return files.includes("store.sqlite") && !files.includes("store.sqlite-wal");
}

/**
 * Resolves once `done` holds, tried every turn (for cases whose timers are mocked). No deadline of its own: the case's
 * timeout is the hang guard (ERNDL-1412).
 */
async function turnsUntil(done: () => boolean): Promise<void> {
	while (!done()) await new Promise((resolve) => setImmediate(resolve));
}
