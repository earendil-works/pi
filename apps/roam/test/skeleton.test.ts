// The skeleton end to end: the real server in this process, its session workers as real processes, a client signed in
// as a test person over WebSocket. One case per rule of the base and the runner: the route admits by `SessionAccess`
// (served by the probe as a test sets it), workers start, idle, crash and take reloads. The worker cases share
// one server: each has its own session and clients, and stops its worker afterwards. Applies and restarts have
// servers of their own.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, before, beforeEach, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, type WorkerRunner, WorkerRunners } from "@earendil-works/pi-roam/v1/server";
import { ids, refused, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { askServer } from "../src/local-socket.ts";
import { Probe } from "./plugins/probe/contract.ts";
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
	shut,
	written,
} from "./support.ts";
import { eventually } from "./until.ts";
import { warmWorkers } from "./worker-cache.ts";

/** Whether the session store in worker directory `dir` records an outbox (Chord's `chord_meta.outbox`), read aside. */
function outboxOf(dir: string): number {
	const db = new DatabaseSync(join(dir, "store.sqlite"), { readOnly: true });
	try {
		return (db.prepare("SELECT outbox FROM chord_meta WHERE singleton = 1").get() as { outbox: number }).outbox;
	} finally {
		db.close();
	}
}

/** The probe on session `id`'s worker, held by a new client signed in as Ann until `release`. */
async function probe(c: TestContext, t: TestServer, id: SessionId) {
	const client = await t.client(ANN, context);
	c.after(() => client.close(context));
	const held = client.hold(Probe, { session: id }, context);
	await until(held.state, (state) => state.kind === "live", within("the probe live", context));
	return held;
}

describe("session workers", () => {
	let t: TestServer;
	let runner: WorkerRunner;
	let sessions = 0;
	let id: SessionId;

	before(async () => {
		t = await testServer({ plugins: [PROBE, AGENTS_PROBE], leaveOut: onlyBuiltIns("runner") }, context);
		await warmWorkers((await t.host.registry(ServerRuntime, context)).value.cacheDir);
		runner = (await t.host.registry(WorkerRunners, context)).value!;
	});
	after(() => t?.close(context));
	beforeEach(async () => {
		id = ids.session(`s${++sessions}`);
		await letIn(t.host, id, ANN, context);
	});
	afterEach(() => runner.stop(id));

	it("a worker starts on the first hold of a caller its session's agent thing lets in, as a process of its own", async (c) => {
		const pid = (await probe(c, t, id)).pid.value;
		assert.notEqual(pid, process.pid);
		assert.ok(alive(pid));
	});

	// Mario's Pi, 2026-12-23: 16 GB of every Node program its agents had run, in the workers' own cache.
	it("a worker keeps its compiled code in the Pi's cache, and no command it runs is told of it", async (c) => {
		const { worker, command, scripts } = await (await probe(c, t, id)).compileCache({}, context);
		const { cacheDir } = (await t.host.registry(ServerRuntime, context)).value;
		assert.equal(dirname(worker), join(cacheDir, "workers"), "the worker's own compile cache is on");
		assert.equal(command, "", "a command inherits no compile cache");
		assert.ok(
			scripts.includes(JSON.stringify(join(cacheDir, "workers"))),
			`its script threads use it too: ${scripts}`,
		);
	});

	it("a caller the session's agent thing doesn't let in starts no worker, and one let out is cut off", async (c) => {
		const bob = { kind: "person", person: ids.person("bob"), name: "Bob" } as const;
		const client = await t.client(bob, context);
		c.after(() => client.close(context));
		await refused(client.get(Probe, { session: id }, context), "forbidden");
		assert.deepEqual(await t.workers(context), {});
		const held = await probe(c, t, id);
		await shut(t.host, id, ANN, context);
		await until(held.state, (state) => state.kind === "failed", within("Ann cut off", context));
	});

	it("a worker nobody holds stops itself after its idle time, cleanly", async (c) => {
		const held = await probe(c, t, id);
		const pid = held.pid.value;
		held.release();
		// A clean exit: the runner has counted it, the session is not failed and the next hold forks again.
		await eventually(
			() => runner.state()[id],
			(worker) => worker === undefined || worker.status === "failed",
		);
		assert.ok(!alive(pid));
		assert.deepEqual(await t.workers(context), {});
		assert.notEqual((await probe(c, t, id)).pid.value, pid);
	});

	it("a worker with work in `WorkerBusy` stays alive unheld, and stops once it is done", async (c) => {
		const held = await probe(c, t, id);
		const pid = held.pid.value;
		await held.busy(1, context);
		held.release();
		// Only the worker knows when the release arrived. It marks two quiet idle intervals with work
		// still pending; an early exit must fail here, not wait forever for a file it will never write.
		const mark = join(t.dataDir, "workers", id, `busy-${pid}`);
		await eventually(() => existsSync(mark) || !alive(pid), Boolean);
		assert.ok(alive(pid));
		const again = await probe(c, t, id);
		assert.equal(again.pid.value, pid);
		await again.busy(0, context);
		again.release();
		await eventually(() => !alive(pid), Boolean);
	});

	it("a plugin switches its session store's outbox, and the next start keeps the setting", async (c) => {
		const dir = join(t.dataDir, "workers", id);
		const held = await probe(c, t, id);
		assert.equal(outboxOf(dir), 0);
		await held.outbox(true, context);
		assert.equal(outboxOf(dir), 1);
		const pid = held.pid.value;
		held.release();
		await runner.stop(id);
		assert.ok(!alive(pid));
		runner.retry(id);
		// The base opens the store with its persisted setting: backup stays on across starts.
		const again = await probe(c, t, id);
		assert.equal(outboxOf(dir), 1);
		// Backup stopped for good.
		await again.outbox(false, context);
		assert.equal(outboxOf(dir), 0);
	});

	// The real image processor drops its instance one second after the last image.
	it("a worker collects its image processor's dropped instance with a full collection, not at V8's leisure (slow)", async (c) => {
		assert.deepEqual(await (await probe(c, t, id)).collectsAfterImage({}, context), {
			width: 1,
			height: 1,
			collected: true,
		});
	});

	it("a worker that crashes fails its session until retry", async (c) => {
		const held = await probe(c, t, id);
		const pid = held.pid.value;
		await held.crash(context);
		await eventually(
			() => t.workers(context),
			(workers) => workers[id]?.status === "failed",
		);
		assert.ok(!alive(pid));
		const client = await t.client(ANN, context);
		c.after(() => client.close(context));
		const next = client.hold(Probe, { session: id }, context);
		const failed = await until(
			next.state,
			(state) => state.kind === "failed",
			within("the new hold failed", context),
		);
		assert.ok(failed.kind === "failed" && failed.cause.kind === "waiting");
		assert.match(failed.cause.error.message, /worker exited \(code 1\)/);
		runner.retry(id);
		await until(next.state, (state) => state.kind === "live", within("retry recovered the hold", context));
		assert.notEqual(next.pid.value, pid);
		assert.equal((await probe(c, t, id)).pid.value, next.pid.value);
	});
});

/** The contract of the plugin the apply test writes (`versioned`): its value, on a session's worker. */
const Versioned = constantContract("versioned");

/** Socket calls and the wrap's process get the case's own hang guard, not an earlier deadline. */
const CASE_MS = 120_000;

describe("applying to a session worker", () => {
	let t: TestServer;
	const id = ids.session("s1");

	beforeEach(async () => {
		// Control serves the apply command and contributes its tools to the harness on the worker.
		t = await testServer(
			{ plugins: [PROBE, AGENTS_PROBE], leaveOut: onlyBuiltIns("runner", "control", "harness"), bases: "installed" },
			context,
		);
		await warmWorkers((await t.host.registry(ServerRuntime, context)).value.cacheDir);
		await letIn(t.host, id, ANN, context);
	});
	afterEach(() => t?.close(context));

	// One apply per change, once the watcher marked it, through the command `pi-roam apply` sends.
	it("an apply ships a changed worker plugin to a running worker", async () => {
		const file = join(t.userRoot, "versioned", "worker.ts");
		const client = await t.client(ANN, context);
		await written(join(t.userRoot, "versioned", "plugin.json"), manifestOf("versioned"));
		await writeFile(file, constantPlugin("versioned", "1"));
		await applied(t, (marks) => marks.set);
		const held = client.hold(Versioned, { session: id }, context);
		await until(held.state, (state) => state.kind === "live", within("the first version live", context));
		assert.equal(held.value.value, "1");
		await writeFile(file, constantPlugin("versioned", "2"));
		await applied(t, (marks) => marks.dirty.includes("versioned"));
		await until(held.value, (value) => value === "2", within("the applied value", context));
	});

	// Astra B1, review round 4, adapted to the decision (one runner, wraps): a plugin changing how workers run, added by
	// an apply while a worker is held, hid that worker from the status `pi-roam stop` kills by.
	it("the status names a held worker after an apply added a wrap, and the wrap's own workers beside it", async (c) => {
		const pid = (await probe(c, t, id)).pid.value;
		// A process the wrap says it runs elsewhere. It waits on stdin until teardown.
		const own = spawn(process.execPath, ["-"], { stdio: ["pipe", "ignore", "ignore"], timeout: CASE_MS });
		c.after(() => own.kill("SIGKILL"));
		await written(join(t.userRoot, "elsewhere", "plugin.json"), manifestOf("elsewhere"));
		await writeFile(join(t.userRoot, "elsewhere", "server.ts"), wrapPlugin(own.pid!));
		await applied(t, (marks) => marks.set);
		const status = await askServer(t.dataDir, { kind: "status" }, CASE_MS);
		assert.ok(status.kind === "answered" && status.answer.kind === "running", JSON.stringify(status));
		assert.deepEqual([...status.answer.workers].sort(), [pid, own.pid!].sort());
		assert.ok(alive(pid));
	});
});

/**
 * A single-file server plugin contributing a wrap that runs everything on the runner beneath, and says it runs `pid`.
 */
function wrapPlugin(pid: number): string {
	return `import {
	defineFacet,
} from "@earendil-works/pi-roam/v1";
import {
	WorkerRunnerWraps,
} from "@earendil-works/pi-roam/v1/server";
export default defineFacet((_host, self) =>
	self.contribute(WorkerRunnerWraps, (inner) => ({
		start: (address, ctx) => inner.start(address, ctx),
		stop: (id) => inner.stop(id),
		retry: (id) => inner.retry(id),
		state: () => inner.state(),
		pids: () => [${pid}, ...inner.pids()],
		reload: (ctx) => inner.reload(ctx),
	})),
);
`;
}

/**
 * Waits until the watcher's marks pass `marked`, then applies once with the command `apply`; asserts no step stopped.
 */
async function applied(t: TestServer, marked: (marks: typeof t.plugins.value) => boolean): Promise<void> {
	await until(t.plugins, marked, within("the watcher's marks", context));
	const reply = await askServer(t.dataDir, { kind: "command", name: "apply" }, CASE_MS);
	assert.ok(reply.kind === "answered" && reply.answer.kind === "answer", JSON.stringify(reply));
	assert.equal((reply.answer.value as { readonly stopped: unknown }).stopped, null);
}

describe("the server", () => {
	it("closes once when asked twice at once, and frees its data directory for the next server", async (c) => {
		const first = await testServer({}, context);
		await Promise.all([first.stop(context), first.stop(context)]);
		const next = await testServer({ dataDir: first.dataDir }, context);
		c.after(() => next.close(context));
		assert.notEqual(next.port, 0);
	});
});
