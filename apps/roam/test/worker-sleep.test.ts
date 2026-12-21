// A session's worker stops while its calls wait for a person (target §9 "Keeping a session's work going", §12; Durable's
// code mode park, earendil-works/pi#12026), on real worker processes: a call a gate parks, the same call from a code
// mode script, two calls in one round or one script (`Promise.all`, `Promise.race`) answered B then A, and a worker
// killed while parked. Each answer reaches a worker started cold by the probe's hold, through a transaction (as an
// inbox's delivery would); the run stays busy throughout, the worker does not. One server: each case makes its own
// session, mailbox and model provider, and stops its last worker. No case changes the runner or the plugins.

import assert from "node:assert/strict";
import { after, before, describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, type WorkerRunner, WorkerRunners } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	callsAnswer,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { Mailbox, WorkerSleepProbe } from "./plugins/worker-sleep/contract.ts";
import { asAgents } from "./sessions-server.ts";
import { alive, onlyBuiltIns } from "./support.ts";
import { eventually } from "./until.ts";
import { warmWorkers } from "./worker-cache.ts";

const PLUGIN = fileURLToPath(new URL("./plugins/worker-sleep", import.meta.url));

type Task = {
	id: number;
	kind: string;
	state: { status: string; signals?: { key: string }[]; outcome?: { status: string } };
};
type Inspected = {
	pid: number;
	wake: { active: boolean; at?: number };
	busy: number;
	live: { run?: unknown };
	tasks: Task[];
	passes: string[];
	runs: string[];
	entries: { kind: string; model?: { role: string; content: { type: string; text?: string }[] }[] }[];
};
type Request = { request: string; closed: boolean; raises: number };

let server: TestServer;
let runner: WorkerRunner;
before(async () => {
	server = await testServer(
		{
			plugins: [PLUGIN, TEST_MODEL_PROVIDER],
			leaveOut: onlyBuiltIns(
				"runner",
				"sessions",
				// Sessions contributes to files (`PlaceFolders`): a real Pi always has files with sessions.
				"files",
				"harness",
				"mentions",
				"providers",
				"auth",
				"secrets",
				"shell-env",
				// Providers and Secrets contribute restore steps. Keep Backup's targets and their registries.
				"backup",
				"environments",
				"radius",
				"ports",
				"mcp",
				"sign-in",
			),
			// The probe keeps each worker busy until its first hold arrives.
			idleMs: 5,
		},
		context,
	);
	await warmWorkers((await server.host.registry(ServerRuntime, context)).value.cacheDir);
	runner = (await server.host.registry(WorkerRunners, context)).value!;
	assert.deepEqual(server.errors, []);
});
after(() => server?.close(context));

/** A session whose model answers `script`, in turn. */
async function sessionWith(c: TestContext, script: readonly string[]): Promise<SessionId> {
	const by = await owner(server, context);
	const store = await thingsStore(server.host, context);
	const session = sessionOf(
		await store.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				workspace: store.pi,
				name: "Sleep",
				input: {},
				by: { kind: "person", person: by.person },
			},
			context,
		),
	);
	c.after(() => runner.stop(session));
	const provider = await testModelProvider(server, { workspace: session, by, script: [...script] }, context);
	await asAgents(
		server.host,
		session,
		(agent, ctx) => agent.setModel!({ model: { provider, model: ids.model("faux-1"), thinking: "off" } }, ctx),
		context,
	);
	return session;
}

/** The session's worker, held (started if it is not running) until `release()`. */
async function probe(session: SessionId) {
	const ref = await server.host.get(WorkerSleepProbe, { session }, context);
	const inspect = async () => JSON.parse(await ref.inspect({}, context)) as Inspected;
	return { ref, session, pid: ref.pid.value, inspect };
}

/** The gated calls parked at their gates: their tasks, sleeping on their requests. */
const sleeping = (state: Inspected) => state.tasks.filter((task) => task.state.status === "sleeping");

/**
 * Whether the worker is not busy: Durable's wake inactive, and `WorkerBusy` 0. The harness follows the wake through
 * `onWake`, which Durable calls in a microtask after `wake()` changed, so `WorkerBusy` may still read 1 a moment after
 * `wake()` reads inactive.
 */
const idle = (state: Inspected) => !state.wake.active && state.busy === 0;

/** Let go of the worker and wait until it stopped by itself: its process gone, the runner running none. */
async function stopped(held: Awaited<ReturnType<typeof probe>>): Promise<void> {
	held.ref.release();
	await eventually(
		() => runner.state()[held.session],
		(worker) => worker === undefined || worker.status === "failed",
	);
	assert.ok(!alive(held.pid));
	assert.deepEqual(await server.workers(context), {});
}

/** The mailbox's requests, by key. */
async function requests(session: SessionId): Promise<Map<string, Request>> {
	const book = await server.host.get(Mailbox, {}, context);
	try {
		return new Map(JSON.parse(await book.requests(session, context)) as [string, Request][]);
	} finally {
		book.release();
	}
}

/** The task and request of the gated call `label` (`""` for a call without one). */
async function target(session: SessionId, label: string): Promise<{ task: number; request: string }> {
	const [key, row] = [...(await requests(session))].find(([candidate]) => candidate.endsWith(`:${label}`))!;
	return { task: Number(key.split(":")[0]), request: row.request };
}

/** The tool results' texts, in order. */
const results = (state: Inspected) =>
	state.entries
		.filter(({ kind }) => kind === "pi.tool-result")
		.flatMap(({ model }) => model![0]!.content.map(({ text }) => text ?? ""));

/** A code mode result's returned value: a string as the script returned it, anything else parsed from its JSON. */
const returned = (text: string): unknown => {
	const value = text.replace(/^Script completed\nWall time [\d.]+ seconds\nOutput:\n/, "");
	return value.startsWith("{") || value.startsWith("[") ? JSON.parse(value) : value;
};

/** Wait until the run answered `finished` and is no longer busy. */
const finished = (inspect: () => Promise<Inspected>) =>
	eventually(inspect, (state) => state.live.run === undefined && JSON.stringify(state.entries).includes("finished"));

describe("a call a gate parks", () => {
	it("lets the worker stop; the answer reaches a cold worker, which runs the call once", async (c) => {
		const session = await sessionWith(c, [callAnswer("gated", {}), "finished"]);
		const first = await probe(session);
		await first.ref.submit({}, context);
		// The run is busy; the worker is not.
		const parked = await eventually(first.inspect, (state) => sleeping(state).length === 1 && idle(state));
		assert.ok(parked.live.run);
		await stopped(first);

		const second = await probe(session);
		assert.notEqual(second.pid, first.pid);
		const { task, request } = await target(session, "");
		assert.equal(await second.ref.answer({ task, request, allow: true }, context), "delivered");
		const end = await finished(second.inspect);
		assert.deepEqual(results(end), [`gated:${second.pid}`]);
		assert.deepEqual(end.runs, ["gated"]);
		assert.equal(await second.ref.answer({ task, request, allow: true }, context), "closed");
		assert.equal((await requests(session)).size, 1);
		second.ref.release();
	});
});

describe("a code mode script waiting on a call a gate parks", () => {
	it("parks: the worker stops after the script's first call, and a cold worker replays it to the end", async (c) => {
		const code =
			"const before = await tools.prior({}); const after = await tools.gated({}); return { before, after };";
		const session = await sessionWith(c, [callAnswer("codemode", { code }), "finished"]);
		const first = await probe(session);
		await first.ref.submit({}, context);
		const parked = await eventually(first.inspect, (state) => sleeping(state).length === 1 && idle(state));
		assert.ok(parked.tasks.some((task) => task.kind === "pi.tool" && task.state.status === "waiting"));
		await stopped(first);

		const second = await probe(session);
		// Open asks the parked call's gate again and recovers nothing else: nothing runs, the worker would stop again.
		const reopened = await eventually(second.inspect, (state) => state.passes.length === 1 && idle(state));
		assert.deepEqual(reopened.runs, []);
		const { task, request } = await target(session, "");
		assert.equal(await second.ref.answer({ task, request, allow: true }, context), "delivered");
		const end = await finished(second.inspect);
		assert.deepEqual(returned(results(end).at(-1)!), { before: `prior:${first.pid}`, after: `gated:${second.pid}` });
		// The prior call ran once, in the first worker; the replay took its stored result.
		assert.deepEqual(end.runs, ["gated"]);
		second.ref.release();
	});

	it("survives a kill of the worker while parked: the runner marks it failed, and after a retry the answer finishes it", async (c) => {
		const code = "return await tools.gated({});";
		const session = await sessionWith(c, [callAnswer("codemode", { code }), "finished"]);
		const first = await probe(session);
		await first.ref.submit({}, context);
		await eventually(first.inspect, (state) => sleeping(state).length === 1 && !state.wake.active);
		// Only the pid this test's worker reported.
		process.kill(first.pid, "SIGKILL");
		await eventually(
			() => server.workers(context),
			(workers) => workers[session]?.status === "failed",
		);
		first.ref.release();
		runner.retry(session);
		const second = await probe(session);
		assert.notEqual(second.pid, first.pid);
		const { task, request } = await target(session, "");
		assert.equal(await second.ref.answer({ task, request, allow: true }, context), "delivered");
		const end = await finished(second.inspect);
		assert.equal(returned(results(end).at(-1)!), `gated:${second.pid}`);
		second.ref.release();
	});
});

describe("two calls answered B then A, each at a cold worker", () => {
	const SCRIPT = (join: string) =>
		`const order = []; const calls = ["a", "b"].map((label) => tools.gated({ label }).then((value) => { order.push(label); return value; })); const result = await Promise.${join}(calls); return { result, order };`;
	const ROUNDS = {
		direct: callsAnswer([
			{ tool: "gated", args: { label: "a" } },
			{ tool: "gated", args: { label: "b" } },
		]),
		all: callAnswer("codemode", { code: SCRIPT("all") }),
		race: callAnswer("codemode", { code: SCRIPT("race") }),
	} as const;

	for (const mode of ["direct", "all", "race"] as const) {
		it(`${mode}: the worker stops while both wait, and again while A waits; one request per call`, async (c) => {
			const session = await sessionWith(c, [ROUNDS[mode], "finished"]);
			let held = await probe(session);
			await held.ref.submit({}, context);
			const both = await eventually(held.inspect, (state) => sleeping(state).length === 2 && !state.wake.active);
			const pids = [held.pid];
			const [a, b] = [await target(session, "a"), await target(session, "b")];
			assert.notEqual(a.task, b.task);
			assert.notEqual(a.request, b.request);
			for (const call of [a, b])
				assert.ok(
					sleeping(both).some((task) => task.id === call.task && task.state.signals![0]!.key === call.request),
				);
			await stopped(held);

			held = await probe(session);
			pids.push(held.pid);
			assert.equal(await held.ref.answer({ ...b, allow: true }, context), "delivered");
			if (mode !== "race") {
				const partial = await eventually(
					held.inspect,
					(state) =>
						sleeping(state).length === 1 &&
						sleeping(state)[0]!.id === a.task &&
						state.live.run !== undefined &&
						!state.wake.active,
				);
				assert.deepEqual(partial.runs, ["b"]);
				await stopped(held);
				held = await probe(session);
				pids.push(held.pid);
				assert.equal(await held.ref.answer({ ...a, allow: true }, context), "delivered");
			}
			const end = await finished(held.inspect);
			assert.equal((await requests(session)).size, 2);
			const texts = results(end);
			// Each result entry is written as its call ends: B's first.
			if (mode === "direct") assert.deepEqual(texts, [`b:${pids[1]}`, `a:${pids[2]}`]);
			else {
				const output = returned(texts.at(-1)!) as { order: string[]; result: unknown };
				assert.deepEqual(output.order, mode === "race" ? ["b"] : ["b", "a"]);
				assert.deepEqual(output.result, mode === "race" ? `b:${pids[1]}` : [`a:${pids[2]}`, `b:${pids[1]}`]);
			}
			if (mode === "race") {
				// The script ended: the loser is aborted without running, its request withdrawn, a late answer closed.
				assert.equal(end.tasks.find((task) => task.id === a.task)?.state.outcome?.status, "aborted");
				assert.ok(!end.runs.includes("a"));
				assert.equal(await held.ref.answer({ ...a, allow: true }, context), "closed");
				assert.equal([...(await requests(session))].find(([key]) => key.endsWith(":a"))![1].closed, true);
			}
			held.ref.release();
		});
	}
});
