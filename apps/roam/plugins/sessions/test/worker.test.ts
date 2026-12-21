// The sessions plugin on a session's worker (target §9; ERNDL-1250 tests 15, 16, 17), the worker a host linked to the
// sessions server as the route links one: the settings the harness follows (`SessionSettings`, from `OwnAgent`: live,
// the conversations' choices from its whole list, `ended` once the session is archived, followed again once restored),
// the reporter (its first report whole and fenced by the worker's own incarnation; a run's failure reported and
// published; each change of the deadline reported as the next wake, the worker busy while it sleeps; a task outside a
// run reported active, A's row pending and the worker busy until it ends; an older worker's active cleared by the next
// worker's first report), what the agent holds (`HeldThings`: a kind's part and an interface-wide part called with the
// things the session's agent is given, by their slots; a thing taken away leaves at once), and `SessionStart` (the
// server only).
// Each case makes its own session, worker and folders; switches and roles change only in that session. The one
// reload of a server facet gets a private server.

import assert from "node:assert/strict";
import { StatementSync } from "node:sqlite";
import { after, afterEach, before, beforeEach, describe, it, type TestContext } from "node:test";
import { binaryCodec } from "@earendil-works/chord";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type Link,
	memoryLinkPair,
	obj,
	type PiRoamPrincipal,
	plugin,
	type RefState,
	type SessionId,
	until,
	untilAborted,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ModelProviderV2 } from "@earendil-works/pi-roam/v1/providers";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { builtInPlugin, ids, pluginFacet, ROOT_CONVERSATION, within } from "@earendil-works/pi-roam/v1/testing";
import {
	defineExtension,
	defineTask,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	Harness,
	ROOT_CONVERSATION_ID,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	defineTool,
	type HarnessPart,
	HarnessPlugins,
	HeldThings,
	type Holding,
	interfaceSlot,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	FAUX,
	type HarnessWorld,
	harnessFacet,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	partFacet,
	SENDER,
	SETTINGS,
	type WorldOptions,
} from "../../../test/harness-world.ts";
import { DEVICES, Device, Local } from "../../../test/things/devices.ts";
import { eventually } from "../../../test/until.ts";
import { ReadAt, SessionStart, type SessionSummary } from "../contract.ts";
import { OwnAgent, type Report } from "../own.ts";
import { serveReporter } from "../reporter.ts";
import { markOf } from "../status.ts";
import sessionsWorker from "../worker.ts";
import { SESSIONS, type SessionsServer, sessionsServer, withMachines } from "./sessions.ts";

/** `value` once known (the settings of a session whose work may have ended before any were). */
function known(value: SessionSettings | undefined | null) {
	return value?.known === true ? value : undefined;
}

let shared: SessionsServer;
let s: SessionsServer;
let w: HarnessWorld | undefined;
/** Workers stopped for a next one on their store: removed after it. */
let stopped: HarnessWorld[] = [];

async function startServer() {
	return sessionsServer(context, [DEVICES, ...(await withMachines(context))], "none");
}

before(async () => {
	shared = await startServer();
});

after(() => shared?.close());

beforeEach(() => {
	s = shared;
	called.devices = [];
});

afterEach(async () => {
	await w?.close(context);
	w = undefined;
	for (const last of stopped) await last.close(context);
	stopped = [];
	if (s !== shared) await s.close();
});

/** What the interface-wide part was last called with, by thing. */
const called = { devices: [] as string[] };

/** A sleep an hour ahead (stored work with a deadline). */
const Sleeper = defineTask<null, { phase: "sleep" } | { phase: "end" }, null>({
	name: "test.sleeper",
	version: 1,
	initial: () => ({ phase: "sleep" }),
	phases: {
		sleep: (_task, runtime, ctx) => runtime.sleepUntil(runtime.now() + 3_600_000, { phase: "end" }, ctx),
		end: (_task, runtime, ctx) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), ctx),
	},
	abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
});

/** A deadline an hour from the test's start: every `FixedSleeper` sleeps until it. */
const AT = ids.epochMs(Date.now() + 3_600_000);

/** A sleep until `AT` (two of them, one after the other, arm the same deadline). */
const FixedSleeper = defineTask<null, { phase: "sleep" } | { phase: "end" }, null>({
	name: "test.fixed-sleeper",
	version: 1,
	initial: () => ({ phase: "sleep" }),
	phases: {
		sleep: (_task, runtime, ctx) => runtime.sleepUntil(AT, { phase: "end" }, ctx),
		end: (_task, runtime, ctx) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), ctx),
	},
	abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
});

/** How often `Counted`'s first phase ran (in any worker of the test). */
let counted = 0;

/** A sleep of 300 ms whose first phase counts its runs. */
const Counted = defineTask<null, { phase: "sleep" } | { phase: "end" }, null>({
	name: "test.counted",
	version: 1,
	initial: () => ({ phase: "sleep" }),
	phases: {
		sleep: (_task, runtime, ctx) => {
			counted++;
			return runtime.sleepUntil(runtime.now() + 300, { phase: "end" }, ctx);
		},
		end: (_task, runtime, ctx) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), ctx),
	},
	abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
});

/** `Holder`'s gates: its phase entered, its abort seen, and the release of its cleanup; how often its phase ran. */
let holding = {
	entered: Promise.withResolvers<void>(),
	cancelled: Promise.withResolvers<void>(),
	release: Promise.withResolvers<void>(),
	runs: 0,
};

/** Fresh gates for `Holder`. */
function holdingAnew(): void {
	holding = {
		entered: Promise.withResolvers(),
		cancelled: Promise.withResolvers(),
		release: Promise.withResolvers(),
		runs: 0,
	};
}

/** The effect the interface-wide part gives once it holds a device (a case sets it; none by default). */
let deviceEffect: HarnessPart["effect"];

/** A task whose phase runs until its invocation is stopped, then holds its cleanup until released (a close joins). */
const Holder = defineTask<null, { phase: "run" }, null>({
	name: "test.holder",
	version: 1,
	initial: () => ({ phase: "run" }),
	phases: {
		run: async (_task, runtime, ctx) => {
			holding.runs++;
			holding.entered.resolve();
			await untilAborted(ctx);
			holding.cancelled.resolve();
			await holding.release.promise;
			return runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), ctx);
		},
	},
	abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
});

/** The test's worker facet: the device kind registered, a part over the interface, the sleeper. */
const parts = defineFacet((_host, self) => {
	thingHarness(self, Local);
	thingHarness(self, Device, (things) => {
		called.devices = things.map(({ thing }) => thing);
		return things.length > 0 && deviceEffect !== undefined ? { effect: deviceEffect } : {};
	});
	self.contribute(HarnessPlugins, [
		defineExtension({ name: "test.sleeps", tasks: [Sleeper, FixedSleeper, Counted, Holder] }),
	]);
});

/**
 * Session `session`'s worker, linked to the sessions server, as the current worker the base records; with `at`, on the
 * store a stopped worker left (the next worker); with `options`, the harness world's own.
 */
async function workerOf(session: SessionId, at?: string, options: WorldOptions = {}): Promise<HarnessWorld> {
	w = await harnessWorld(context, {
		standIn: false,
		session,
		server: s.n.host,
		facets: [
			{ name: SESSIONS, facet: sessionsWorker },
			{ name: "test.parts", facet: parts },
		],
		...(at === undefined ? {} : { at }),
		...options,
	});
	s.current.set(session, w.host.incarnation);
	return w;
}

/** Stops the current worker (as its close does) and starts the next one on its store: a worker after a restore. */
async function nextWorker(session: SessionId): Promise<HarnessWorld> {
	const last = w!;
	await last.stop(context);
	stopped.push(last);
	return workerOf(session, last.path);
}

describe("the settings", () => {
	it("follow the agent thing live, end when the session is archived, and follow again once restored", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const worker = await workerOf(session);
		const settings = await worker.host.registry(SessionSettings, context);
		const first = await until(settings, (value) => value !== undefined, within("the settings", context));
		assert.deepEqual([first?.ended, known(first)?.model], [false, null]);
		const model = { provider: ids.thing("p1", ModelProviderV2), model: ids.model("m1"), thinking: "low" } as const;
		await s.store.setModel({ agentThing: agent, model }, context);
		await until(settings, (value) => known(value)?.model?.model === "m1", within("the model", context));
		await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
		const ended = await until(settings, (value) => value?.ended === true, within("the end", context));
		assert.equal(known(ended)?.model?.model, "m1", "the choices last followed are kept");
		await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: false }, context);
		await until(settings, (value) => value?.ended === false, within("the restore", context));
	});

	it("follow the conversations' choices, set and dropped; a change of the defaults alone keeps their map", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const worker = await workerOf(session);
		const settings = await worker.host.registry(SessionSettings, context);
		await until(settings, (value) => value !== undefined, within("the settings", context));
		const location = { machine: ids.thing("box", MachineV1), folder: ids.folder("/w") };
		await s.store.moveLocation({ agentThing: agent, conversation: ROOT_CONVERSATION, location }, context);
		const moved = await until(
			settings,
			(value) => known(value)?.conversations.get(ROOT_CONVERSATION)?.location !== undefined,
			within("the choice", context),
		);
		assert.deepEqual(known(moved)?.conversations.get(ROOT_CONVERSATION), {
			conversation: ROOT_CONVERSATION,
			location,
		});
		const model = { provider: ids.thing("p1", ModelProviderV2), model: ids.model("m1"), thinking: "low" } as const;
		await s.store.setModel({ agentThing: agent, model }, context);
		const defaults = await until(
			settings,
			(value) => known(value)?.model?.model === "m1",
			within("the model", context),
		);
		// The harness applies no conversation's entry again for a change of the defaults alone.
		assert.equal(known(defaults)?.conversations, known(moved)?.conversations);
		await s.store.moveLocation({ agentThing: agent, conversation: ROOT_CONVERSATION, location: null }, context);
		await until(settings, (value) => known(value)?.conversations.size === 0, within("the move dropped", context));
	});

	// An agent's `edit` moves it, and its script's next call works in the new place (a script that removed its worktree
	// and moved back ran its next command in the removed folder): the move's answer comes after its state.
	it("reach the harness before a move the worker makes answers: its next call works in the new place", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const worker = await workerOf(session);
		const harness = await worker.harness(context);
		const objects = await eventually(
			() => harness.objects,
			(held) => held !== undefined,
		);
		const configure = withTicks(objects!.agent, "configure")!;
		const { location } = (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0]!;
		for (const folder of ["/one", "/two", "/three"]) {
			const to = { machine: location!.machine, folder: await s.folder(folder) };
			await worker.host.root(
				(ctx) => configure.moveLocation({ conversation: ROOT_CONVERSATION, location: to }, ctx),
				context,
			);
			assert.equal((await harness.location(ROOT_CONVERSATION, context))?.folder, to.folder);
		}
	});
});

describe("an archive freezes the session's work", () => {
	it("closes Durable and stops the worker; the next worker resumes a background sleep due meanwhile", async () => {
		const session = await s.session("Robot");
		const worker = await workerOf(session);
		const settings = await worker.host.registry(SessionSettings, context);
		await until(settings, (value) => value?.ended === false, within("the settings", context));
		const harness = await worker.harness(context);
		counted = 0;
		const task = await harness.durable.commit(
			(tx) =>
				tx.createTask(Counted, null, {
					ownership: { kind: "conversation" },
					conversationId: ROOT_CONVERSATION_ID,
					background: true,
				}),
			context,
		);
		await until(harness.deadline, ({ wakeAt }) => wakeAt !== undefined, within("the sleep armed", context));
		await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
		await eventually(
			() => worker.closes(),
			(count) => count === 1,
		);
		await assert.rejects(harness.durable.inspect(context));
		await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: false }, context);
		const next = await nextWorker(session);
		const resumed = await next.harness(context);
		await eventually(
			() => resumed.durable.getTask(task, context),
			(record) => record?.state.status === "terminal",
		);
		assert.equal(counted, 1, "its first phase ran once, before the archive");
	});

	// Astra, ERNDL-1250 keeper delta recheck: the end's abort enabled scheduling on a harness not resumed yet, and a
	// pending background task ran while the session stayed archived.
	it("runs nothing after the end on a worker not resumed yet: a background task waits for the restore", async (t) => {
		const session = await s.session("Robot");
		const gate = holdMembersFollow(t);
		const starting = workerOf(session);
		await gate.reached;
		try {
			const worker = await starting;
			const harness = await worker.harness(context);
			counted = 0;
			const task = await harness.durable.commit(
				(tx) =>
					tx.createTask(Counted, null, {
						ownership: { kind: "conversation" },
						conversationId: ROOT_CONVERSATION_ID,
						background: true,
					}),
				context,
			);
			assert.equal((await harness.durable.inspect(context)).scheduling, "paused");
			await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
			await eventually(
				() => worker.closes(),
				(count) => count === 1,
			);
			gate.release();
			// Closed: nothing of this worker runs any more, and nothing ran.
			assert.equal(counted, 0);
			await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: false }, context);
			const next = await nextWorker(session);
			const resumed = await next.harness(context);
			await eventually(
				() => resumed.durable.getTask(task, context),
				(record) => record?.state.status === "terminal",
			);
			assert.equal(counted, 1);
		} finally {
			gate.release();
		}
	});

	// Astra, ERNDL-1250 keeper delta recheck: archived, restored before the first follow, archived again, the follower
	// reloaded while denied; restored, the latest choices.
	it("follows archive and restore flapping, a reload while denied included; restored, the latest choices", async (t) => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const gate = holdMembersFollow(t);
		const starting = workerOf(session);
		await gate.reached;
		try {
			const worker = await starting;
			const settings = await worker.host.registry(SessionSettings, context);
			const own = worker.host.hold(OwnAgent, { session }, context);
			const archive = (archived: boolean) =>
				s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived }, context);
			try {
				await archive(true);
				await until(settings, (value) => value?.ended === true, within("the first end", context));
				gate.release();
				await archive(false);
				await until(own.state, (state) => state.kind === "live", within("the first restore", context));
				await archive(true);
				await until(own.state, (state) => state.kind === "failed", within("the second denial", context));
				await worker.reload(SESSIONS, context);
				await until(settings, (value) => value?.ended === true, within("ended after the reload", context));
				const location = { machine: ids.thing("box", MachineV1), folder: ids.folder("/w") };
				await s.store.moveLocation({ agentThing: agent, conversation: ROOT_CONVERSATION, location }, context);
				await archive(false);
				await until(
					settings,
					(value) =>
						value?.ended === false && value.conversations.get(ROOT_CONVERSATION)?.location?.folder === "/w",
					within("the latest choices", context),
				);
				assert.ok(worker.closes() >= 1, "the first end closed Durable and stopped the worker");
				assert.deepEqual(
					worker.errors.filter((error) => error.kind === "routine_failed"),
					[],
				);
			} finally {
				own.release();
			}
		} finally {
			gate.release();
		}
	});

	// Astra, ERNDL-1250 close delta: the reporter's location read of a reported subagent outlived the close and rejected
	// unhandled ("Session is closed"), which ends a real worker before Durable joined what it stopped.
	for (const end of ["archive", "removal", "restore during the close"] as const) {
		it(`reads nothing of a closing Durable once the work ended, and nothing goes unhandled (${end})`, async (t) => {
			holdingAnew();
			const unhandled: unknown[] = [];
			const listener = (error: unknown) => void unhandled.push(error);
			process.on("unhandledRejection", listener);
			const session = await s.session("Robot");
			const agent = await s.agentOf(session);
			const worker = await workerOf(session);
			const harness = await worker.harness(context);
			const settings = await worker.host.registry(SessionSettings, context);
			// The reporter's location reads made once this harness began closing.
			let late = 0;
			const location = harness.location.bind(harness);
			t.mock.method(harness, "location", (...args: Parameters<typeof location>) => {
				if (harness.closing) late++;
				return location(...args);
			});
			try {
				// A subagent the reporter follows, owned by a task that holds the close until released.
				const child = await harness.durable.commit(async (tx) => {
					const owner = await tx.createTask(Holder, null, {
						ownership: { kind: "conversation" },
						conversationId: ROOT_CONVERSATION_ID,
					});
					return (await tx.createConversation({ ownership: { kind: "task", taskId: owner } })).id;
				}, context);
				const key = conversationKey(child);
				await s.store.addAgent({ agentThing: agent, agent: { conversation: key, name: "helper" } }, context);
				await holding.entered.promise;
				await eventually(
					async () => (await s.store.conversations.ofAgentThing.page({ agentThing: agent }, 5, context)).items,
					(items) => items.some((row) => row.conversation === key),
				);
				if (end === "removal") await s.n.things.removeWorkspace({ workspace: session }, context);
				else await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
				await holding.cancelled.promise;
				await until(settings, (value) => value?.ended === true, within("the end", context));
				if (end === "restore during the close") {
					await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: false }, context);
					await s.store.moveLocation(
						{
							agentThing: agent,
							location: { machine: ids.thing("box", MachineV1), folder: ids.folder("/restored") },
						},
						context,
					);
					await until(
						settings,
						(value) => known(value)?.location?.folder === "/restored",
						within("the restored settings", context),
					);
				}
				holding.release.resolve();
				await eventually(
					() => worker.closes(),
					(count) => count === 1,
				);
				assert.deepEqual([unhandled, late], [[], 0]);
			} finally {
				holding.release.resolve();
				process.off("unhandledRejection", listener);
			}
		});
	}

	// Astra, ERNDL-1250 close recheck: a reload of the harness plugin while the close joined a task cancelled the
	// routine that stopped the worker, and the replacement harness reopened Durable on the same worker and ran the task
	// again.
	it("ends the worker whatever reloads while its Durable closes: the replacement harness opens nothing", async (t) => {
		holdingAnew();
		const session = await s.session("Robot");
		const worker = await workerOf(session);
		const harness = await worker.harness(context);
		const settings = await worker.host.registry(SessionSettings, context);
		const harnesses = await worker.host.registry(SessionHarness, context);
		const archive = (archived: boolean) =>
			s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived }, context);
		// Durable opened on this worker once it is ending (a second Durable on the store the first still closes).
		let late = 0;
		const open = Harness.open.bind(Harness);
		t.mock.method(Harness, "open", (...args: Parameters<typeof open>) => {
			if (harness.closing) late++;
			return open(...args);
		});
		try {
			await harness.durable.commit(
				(tx) =>
					tx.createTask(Holder, null, {
						ownership: { kind: "conversation" },
						conversationId: ROOT_CONVERSATION_ID,
					}),
				context,
			);
			await holding.entered.promise;
			await archive(true);
			await holding.cancelled.promise;
			await archive(false);
			await until(settings, (value) => value?.ended === false, within("the restore", context));
			const reload = worker.reload((await harnessFacet(context)).name, context);
			await until(harnesses, (value) => value !== harness, within("the old harness withdrawn", context));
			holding.release.resolve();
			await reload;
			await eventually(
				() => worker.closes(),
				(count) => count === 1,
			);
			assert.equal(holding.runs, 1, "the task ran once: nothing reopened Durable on this worker");
			// The replacement harness, made on the ending worker, opened nothing: none is contributed.
			const replacement = await harnesses.watch(context);
			try {
				assert.equal(replacement.value, undefined);
			} finally {
				await replacement.stop();
			}
			assert.equal(late, 0, "no Durable opened on the ending worker");
		} finally {
			holding.release.resolve();
		}
	});

	// Astra, ERNDL-1250 close recheck: a restore during the close gave a part a device, and its effect started on the
	// closed Durable.
	it("starts no part effect on a worker whose Durable closes, a device given after a restore included", async () => {
		holdingAnew();
		const ran: boolean[] = [];
		deviceEffect = async () => void ran.push(true);
		try {
			const session = await s.session("Robot");
			const one = await s.n.host.get(OneThing, { kind: Local.name }, context);
			const device = await until(one.thing, (id) => id !== "", within("the device", context));
			// Hidden in the session: no device there until shown again.
			const item = { kind: "thing", thing: device } as const;
			await s.n.things.setSwitch({ workspace: session, item, shown: false }, context);
			const worker = await workerOf(session);
			const harness = await worker.harness(context);
			const settings = await worker.host.registry(SessionSettings, context);
			const held = await worker.host.registry(HeldThings, context);
			const slot = interfaceSlot(Device.name, "test.parts");
			await until(held, (value) => value !== undefined, within("the holding", context));
			await harness.durable.commit(
				(tx) =>
					tx.createTask(Holder, null, {
						ownership: { kind: "conversation" },
						conversationId: ROOT_CONVERSATION_ID,
					}),
				context,
			);
			await holding.entered.promise;
			await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
			await holding.cancelled.promise;
			await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: false }, context);
			await until(settings, (value) => value?.ended === false, within("the restore", context));
			await s.n.things.setSwitch({ workspace: session, item }, context);
			await until(
				held,
				(value) => value?.things.get(slot)?.[0]?.thing === device,
				within("the device held", context),
			);
			holding.release.resolve();
			await eventually(
				() => worker.closes(),
				(count) => count === 1,
			);
			assert.deepEqual(ran, []);
		} finally {
			holding.release.resolve();
			deviceEffect = undefined;
		}
	});

	// Astra, ERNDL-1250 worker-end recheck: an end seen while the harness still opened Durable was erased by a restore
	// before the open answered, and the worker resumed its stored work.
	for (const then of ["stays ended", "restored before the open answers"] as const) {
		it(`ends the worker for good at an end seen while Durable opens (${then}): nothing runs`, async (t) => {
			const session = await s.session("Robot");
			counted = 0;
			// The store a worker left with a pending background task (nothing resumed it).
			const seed = await harnessWorld(context, { facets: [{ name: "test.parts", facet: parts }] });
			const seeded = await seed.harness(context);
			await seeded.durable.commit(
				(tx) =>
					tx.createTask(Counted, null, {
						ownership: { kind: "conversation" },
						conversationId: ROOT_CONVERSATION_ID,
						background: true,
					}),
				context,
			);
			await seed.stop(context);
			stopped.push(seed);
			const opening = Promise.withResolvers<void>();
			const gate = Promise.withResolvers<void>();
			const open = Harness.open.bind(Harness);
			t.mock.method(Harness, "open", async (...args: Parameters<typeof open>) => {
				opening.resolve();
				await gate.promise;
				return open(...args);
			});
			const runtimes = Promise.withResolvers<WorkerRuntime>();
			const monitor = defineFacet((host) =>
				contribute(host, "test.monitor", (self) => {
					const runtime = self.registry(WorkerRuntime);
					self.onLive(async () => runtimes.resolve(runtime.value));
				}),
			);
			const loading = harnessWorld(context, {
				at: seed.path,
				standIn: false,
				session,
				server: s.n.host,
				facets: [
					{ name: SESSIONS, facet: sessionsWorker },
					{ name: "test.monitor", facet: monitor },
					{ name: "test.parts", facet: parts },
				],
			});
			try {
				await opening.promise;
				const runtime = await runtimes.promise;
				const settings = await runtime.host.registry(SessionSettings, context);
				await until(settings, (value) => value?.ended === false, within("the settings", context));
				const archive = (archived: boolean) =>
					s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived }, context);
				await archive(true);
				await until(settings, (value) => value?.ended === true, within("the end", context));
				assert.equal(runtime.ending, true, "the end latched at once, before the harness opened");
				if (then === "restored before the open answers") {
					await archive(false);
					await until(settings, (value) => value?.ended === false, within("the restore", context));
				}
				gate.resolve();
				w = await loading;
				await eventually(
					() => w!.closes(),
					(count) => count === 1,
				);
				assert.equal(counted, 0, "the stored task never ran on the ended worker");
			} finally {
				gate.resolve();
				w = await loading;
			}
		});
	}

	// Astra, ERNDL-1250 worker-end recheck: a worker ending while its harness opened still started a part's effect.
	it("starts no part effect once the worker is ending, the end coming while its harness opens", async (t) => {
		holdingAnew();
		const session = await s.session("Robot");
		const opening = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const open = Harness.open.bind(Harness);
		t.mock.method(Harness, "open", async (...args: Parameters<typeof open>) => {
			opening.resolve();
			await gate.promise;
			return open(...args);
		});
		const runtimes = Promise.withResolvers<WorkerRuntime>();
		const monitor = defineFacet((host) =>
			contribute(host, "test.monitor", (self) => {
				const runtime = self.registry(WorkerRuntime);
				self.onLive(async () => runtimes.resolve(runtime.value));
			}),
		);
		const ran: boolean[] = [];
		deviceEffect = async () => void ran.push(true);
		const loading = harnessWorld(context, {
			standIn: false,
			session,
			server: s.n.host,
			facets: [
				{ name: SESSIONS, facet: sessionsWorker },
				{ name: "test.monitor", facet: monitor },
				{ name: "test.parts", facet: parts },
			],
		});
		try {
			await opening.promise;
			const runtime = await runtimes.promise;
			const held = await runtime.host.registry(HeldThings, context);
			const slot = interfaceSlot(Device.name, "test.parts");
			await until(held, (value) => (value?.things.get(slot)?.length ?? 0) > 0, within("the device", context));
			runtime.atEnd(() => holding.release.promise);
			runtime.end();
			gate.resolve();
			w = await loading;
			holding.release.resolve();
			await eventually(
				() => w!.closes(),
				(count) => count === 1,
			);
			assert.deepEqual(ran, []);
			// What opened during the end was closed again: no harness is contributed.
			const harnesses = await runtime.host.registry(SessionHarness, context);
			assert.equal(harnesses.value, undefined);
		} finally {
			gate.resolve();
			holding.release.resolve();
			deviceEffect = undefined;
			w = await loading;
		}
	});

	// Astra, ERNDL-1250 worker-end registration recheck: a reload's close of Durable took the end's step back before it
	// joined the task, so an archive then stopped the worker before the join.
	it("waits for Durable's join before it stops, an archive coming while a reload already closes Durable", async () => {
		holdingAnew();
		const session = await s.session("Robot");
		const worker = await workerOf(session);
		const harness = await worker.harness(context);
		const settings = await worker.host.registry(SessionSettings, context);
		const harnesses = await worker.host.registry(SessionHarness, context);
		await harness.durable.commit(
			(tx) =>
				tx.createTask(Holder, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		await holding.entered.promise;
		const reload = worker.reload((await harnessFacet(context)).name, context);
		try {
			await holding.cancelled.promise;
			await until(harnesses, (value) => value !== harness, within("the old harness withdrawn", context));
			await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
			await until(settings, (value) => value?.ended === true, within("the end", context));
			assert.equal(worker.closes(), 0, "the worker waits for the join the reload's close owes");
		} finally {
			holding.release.resolve();
			await reload;
		}
		await eventually(
			() => worker.closes(),
			(count) => count === 1,
		);
		assert.equal(holding.runs, 1);
	});

	// Astra, ERNDL-1250 end-join recheck: the shared close ran under the reload's teardown context, which Chord's native
	// close deadline aborts; the end took that rejection as the settled close and stopped the worker before the join.
	it("waits for the join past the reload's native close deadline: the close is owed whole", async () => {
		holdingAnew();
		const session = await s.session("Robot");
		// Whether Durable had closed at each stop the worker asked for.
		const stops: boolean[] = [];
		let closed = false;
		const worker = await workerOf(session, undefined, {
			closeTimeout: 20,
			onClose: () => void stops.push(closed),
		});
		const harness = await worker.harness(context);
		const durable = harness.durable;
		void durable.closed.then(() => {
			closed = true;
		});
		const settings = await worker.host.registry(SessionSettings, context);
		await durable.commit(
			(tx) =>
				tx.createTask(Holder, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		await holding.entered.promise;
		const reload = worker.reload((await harnessFacet(context)).name, context);
		try {
			await holding.cancelled.promise;
			// The reload's teardown stopped waiting (its native close timed out): the join is still under way.
			await eventually(
				() => worker.errors,
				(errors) => errors.some((error) => error.kind === "close_timeout"),
			);
			await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
			await until(settings, (value) => value?.ended === true, within("the end", context));
			await new Promise((resolve) => setImmediate(resolve));
			assert.deepEqual(stops, [], "no stop before the join");
		} finally {
			holding.release.resolve();
			await reload;
		}
		await eventually(
			() => stops.length,
			(count) => count === 1,
		);
		assert.deepEqual(stops, [true], "one stop, once Durable closed");
	});

	// Astra, ERNDL-1250 worker-end recheck: the runner's idle stop saw the ending worker idle (no holds, calls, jobs,
	// nothing busy) and stopped it while Durable's close still joined a task.
	it("is not stopped by the runner's idle stop while it ends: the end stops it once the join is done", async (t) => {
		holdingAnew();
		const session = await s.session("Robot");
		const idleMs = 50;
		const worker = await harnessWorld(context, {
			standIn: false,
			session,
			server: s.n.host,
			idleMs,
			facets: [
				{ name: SESSIONS, facet: sessionsWorker },
				{ name: "test.parts", facet: parts },
				await pluginFacet(builtInPlugin("runner"), "worker", context),
			],
		});
		w = worker;
		s.current.set(session, worker.host.incarnation);
		const harness = await worker.harness(context);
		const settings = await worker.host.registry(SessionSettings, context);
		const harnesses = await worker.host.registry(SessionHarness, context);
		const busy = await worker.host.registry(WorkerBusy, context);
		await harness.durable.commit(
			(tx) =>
				tx.createTask(Holder, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		await holding.entered.promise;
		// The running task keeps the worker busy. Mock from here so the next idle timer is ours; five
		// intervals still leave the reload's 30 s close deadline and the host's 5 s activation deadline alone.
		await until(busy, (count) => count > 0, within("busy with the holder", context));
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const reload = worker.reload((await harnessFacet(context)).name, context);
		try {
			await holding.cancelled.promise;
			await until(harnesses, (value) => value !== harness, within("the old harness withdrawn", context));
			await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
			await until(settings, (value) => value?.ended === true, within("the end", context));
			await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: false }, context);
			await until(settings, (value) => value?.ended === false, within("the restore", context));
			// Nothing on the worker is busy or held any more; several idle times pass while the join holds.
			await until(busy, (count) => count === 0, within("no busy task", context));
			await until(
				worker.host.activity,
				({ references, calls, jobs, lingering }) => references + calls + jobs + lingering === 0,
				within("no activity", context),
			);
			assert.equal(busy.value, 0);
			await new Promise((resolve) => setImmediate(resolve));
			t.mock.timers.tick(idleMs * 5);
			assert.equal(worker.closes(), 0, "no stop while the end owes the join");
		} finally {
			t.mock.timers.reset();
			holding.release.resolve();
			await reload;
		}
		await eventually(
			() => worker.closes(),
			(count) => count === 1,
		);
		assert.equal(holding.runs, 1);
	});

	// Astra, ERNDL-1250 end-join recheck: a failed open's cleanup ran under the opening's context; cancelled by the
	// activation deadline, the cleanup's caller returned and the end stopped the worker with Durable still closing.
	for (const failure of ["fails", "is cancelled by the activation deadline"] as const) {
		it(`waits for a failed open's cleanup to close what it acquired: the open ${failure}`, async (t) => {
			const session = await s.session("Robot");
			const inRoot = Promise.withResolvers<void>();
			const fail = Promise.withResolvers<void>();
			const inCleanup = Promise.withResolvers<void>();
			const cleanup = Promise.withResolvers<void>();
			let closed = false;
			const open = Harness.open.bind(Harness);
			t.mock.method(Harness, "open", async (storage: Parameters<typeof open>[0], ...rest: unknown[]) => {
				const durable = await open(storage, ...(rest as [Parameters<typeof open>[1], Parameters<typeof open>[2]]));
				void durable.closed.then(() => {
					closed = true;
				});
				const close = storage.close.bind(storage);
				t.mock.method(storage, "close", async (...args: Parameters<typeof close>) => {
					inCleanup.resolve();
					await cleanup.promise;
					return close(...args);
				});
				t.mock.method(durable, "root", async (ctx: Context) => {
					inRoot.resolve();
					if (failure === "is cancelled by the activation deadline") {
						await untilAborted(ctx);
						throw new Error("the root's wait was cancelled");
					}
					await fail.promise;
					throw new Error("the root failed");
				});
				return durable;
			});
			const runtimes = Promise.withResolvers<WorkerRuntime>();
			const monitor = defineFacet((host) =>
				contribute(host, "test.monitor", (self) => {
					const runtime = self.registry(WorkerRuntime);
					self.onLive(async () => runtimes.resolve(runtime.value));
				}),
			);
			// Whether Durable had closed at each stop the worker asked for.
			const stops: boolean[] = [];
			// Chord arms its activation timer at load. Only this worker is starting; advance once the other
			// sessions objects are ready, and restore real timers before the archive or any teardown.
			if (failure !== "fails") t.mock.timers.enable({ apis: ["setTimeout"] });
			const loading = harnessWorld(context, {
				standIn: false,
				session,
				server: s.n.host,
				facets: [
					{ name: SESSIONS, facet: sessionsWorker },
					{ name: "test.monitor", facet: monitor },
					{ name: "test.parts", facet: parts },
				],
				onClose: () => void stops.push(closed),
			});
			try {
				await inRoot.promise;
				const runtime = await runtimes.promise;
				const settings = await runtime.host.registry(SessionSettings, context);
				await until(settings, (value) => value?.ended === false, within("the settings", context));
				if (failure === "fails") fail.resolve();
				else {
					const held = await runtime.host.registry(HeldThings, context);
					await until(held, (holding) => holding !== undefined, within("the first set settled", context));
					// Only the harness's open is held: cancel it at the harness world's 5 s activation deadline.
					t.mock.timers.tick(5000);
					t.mock.timers.reset();
				}
				// The cleanup holds; the end comes meanwhile.
				await inCleanup.promise;
				await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
				await until(settings, (value) => value?.ended === true, within("the end", context));
				await new Promise((resolve) => setImmediate(resolve));
				assert.deepEqual(stops, [], "no stop while the cleanup still closes Durable");
			} finally {
				fail.resolve();
				cleanup.resolve();
				w = await loading;
			}
			await eventually(
				() => stops.length,
				(count) => count === 1,
			);
			assert.deepEqual(stops, [true], "one stop, once Durable closed");
		});
	}

	// Astra, ERNDL-1250 worker-end registration recheck: an end while `Harness.open` answered (Durable acquired) stopped
	// the worker before that Durable closed.
	it("waits for the Durable an open under way acquired to close, the end coming during the open", async (t) => {
		const session = await s.session("Robot");
		const acquired = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		let closed = false;
		const open = Harness.open.bind(Harness);
		t.mock.method(Harness, "open", async (...args: Parameters<typeof open>) => {
			const durable = await open(...args);
			void durable.closed.then(() => {
				closed = true;
			});
			acquired.resolve();
			await release.promise;
			return durable;
		});
		const runtimes = Promise.withResolvers<WorkerRuntime>();
		const monitor = defineFacet((host) =>
			contribute(host, "test.monitor", (self) => {
				const runtime = self.registry(WorkerRuntime);
				self.onLive(async () => runtimes.resolve(runtime.value));
			}),
		);
		// Whether the acquired Durable had closed at each stop the worker asked for.
		const stops: boolean[] = [];
		const loading = harnessWorld(context, {
			standIn: false,
			session,
			server: s.n.host,
			facets: [
				{ name: SESSIONS, facet: sessionsWorker },
				{ name: "test.monitor", facet: monitor },
				{ name: "test.parts", facet: parts },
			],
			onClose: () => void stops.push(closed),
		});
		try {
			await acquired.promise;
			const runtime = await runtimes.promise;
			const settings = await runtime.host.registry(SessionSettings, context);
			await until(settings, (value) => value?.ended === false, within("the settings", context));
			await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
			await until(settings, (value) => value?.ended === true, within("the end", context));
			assert.equal(runtime.ending, true);
			await new Promise((resolve) => setImmediate(resolve));
			assert.deepEqual([closed, stops], [false, []], "the end waits for the open under way");
		} finally {
			release.resolve();
			w = await loading;
		}
		await eventually(
			() => w!.closes(),
			(count) => count === 1,
		);
		assert.deepEqual(stops, [true], "one stop, once the acquired Durable closed");
	});

	it("closes Durable and stops the worker once the session is removed", async () => {
		const session = await s.session("Robot");
		const worker = await workerOf(session);
		const settings = await worker.host.registry(SessionSettings, context);
		await until(settings, (value) => value?.ended === false, within("the settings", context));
		await s.n.things.removeWorkspace({ workspace: session }, context);
		await eventually(
			() => worker.closes(),
			(count) => count === 1,
		);
	});
});

describe("the settings while their members open", () => {
	// Astra, ERNDL-1250 keeper delta: archived while the worker's first follow of OwnAgent's members was under way, the
	// denial rejected the follow and was never seen: no `ended`, and the harness ran a pending task after its readiness
	// bound.
	it("publish ended when archived before the members' first follow is answered; follow once restored", async (t) => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const gate = holdMembersFollow(t);
		const starting = workerOf(session);
		await gate.reached;
		try {
			const worker = await starting;
			const settings = await worker.host.registry(SessionSettings, context);
			const harness = await worker.harness(context);
			await harness.durable.commit(
				(tx) =>
					tx.createTask(FixedSleeper, null, {
						ownership: { kind: "conversation" },
						conversationId: ROOT_CONVERSATION_ID,
					}),
				context,
			);
			const own = worker.host.hold(OwnAgent, { session }, context);
			try {
				await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
				await until(own.state, (state) => state.kind === "failed", within("the denial", context));
				gate.release();
				// Ended first: the pending sleep never runs (it would arm the deadline after the harness's readiness
				// bound).
				const first = await Promise.race([
					until(settings, (value) => value?.ended === true, within("the end", context)).then(() => "ended"),
					until(harness.deadline, (value) => value.wakeAt === AT, within("the sleep", context)).then(
						() => "the archived session's work ran",
					),
				]);
				assert.equal(first, "ended");
				await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: false }, context);
				await until(settings, (value) => value?.ended === false, within("the restore", context));
				const location = { machine: ids.thing("box", MachineV1), folder: ids.folder("/w") };
				await s.store.moveLocation({ agentThing: agent, conversation: ROOT_CONVERSATION, location }, context);
				await until(
					settings,
					(value) => known(value)?.conversations.get(ROOT_CONVERSATION)?.location?.folder === "/w",
					within("a choice after the restore", context),
				);
				// The denial while the members opened is no failure of the follower.
				assert.deepEqual(
					worker.errors.filter((error) => error.kind === "routine_failed"),
					[],
				);
			} finally {
				own.release();
			}
		} finally {
			gate.release();
		}
	});
});

/**
 * Holds back every frame the first worker sends the server from its first follow of an `OwnAgent` member on, in order,
 * until `release`; the server's frames still reach the worker (a denial among them). A later worker's link is not held.
 */
function holdMembersFollow(t: TestContext): { readonly reached: Promise<void>; release(): void } {
	const reached = Promise.withResolvers<void>();
	let release = () => {};
	/** Whether the first worker's link was accepted. */
	let first = false;
	const accept = s.n.host.accept.bind(s.n.host);
	t.mock.method(
		s.n.host,
		"accept",
		(to: Link, ...rest: Parameters<typeof accept> extends [Link, ...infer R] ? R : never) => {
			if (first) return accept(to, ...rest);
			first = true;
			const gated: Link = {
				send: (bytes) => to.send(bytes),
				onMessage: (listener) => {
					/** The worker's holds of `OwnAgent`. */
					const holds = new Set<number>();
					const held: Uint8Array[] = [];
					let state: "open" | "holding" | "released" = "open";
					release = () => {
						state = "released";
						for (const bytes of held.splice(0)) listener(bytes);
					};
					to.onMessage((bytes) => {
						const message = binaryCodec.decode(bytes);
						if (message.kind === "hold" && message.type === OwnAgent.name) holds.add(message.hold);
						if (
							state === "open" &&
							message.kind === "follow" &&
							holds.has(message.hold) &&
							message.members.length > 0
						) {
							state = "holding";
							reached.resolve();
						}
						if (state === "holding") held.push(bytes);
						else listener(bytes);
					});
				},
				onClose: (listener) => to.onClose(listener),
				close: () => to.close(),
			};
			return accept(gated, ...rest);
		},
	);
	return { reached: reached.promise, release: () => release() };
}

describe("the reporter", () => {
	it("sends a whole first report fenced by the worker's incarnation, then a run's failure, published", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const worker = await workerOf(session);
		await eventually(
			async () => (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0],
			(row) => row?.incarnation === worker.host.incarnation && row.seq >= 1,
		);
		// No model chosen: the run ends `no_model`, a failure the reporter maps and the World shows.
		const harness = await worker.harness(context);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r1", author: SENDER }, context);
		await (await harness.durable.submission(id, context))!.wait(context);
		const things = await s.n.host.get(Things, {}, context);
		await eventually(
			async () => (await things.factsOf({ rows: [session] }, context))[0],
			(facts) => facts?.attention === "failed",
		);
		const conversations = (await s.store.conversations.ofAgentThing.page({ agentThing: agent }, 10, context)).items;
		assert.deepEqual(
			conversations.map(({ conversation, run }) => [conversation, run.kind]),
			[[ROOT_CONVERSATION, "failed"]],
		);
	});

	it("reports each change of the deadline as the next wake (cleared: none); the worker is busy while it sleeps", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const worker = await workerOf(session);
		const harness = await worker.harness(context);
		const busy = await worker.host.registry(WorkerBusy, context);
		const wakeAt = async () => (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0]?.wakeAt;
		const sleeper = await harness.durable.commit(
			(tx) =>
				tx.createTask(Sleeper, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		const { wakeAt: at } = await until(
			harness.deadline,
			(value) => value.wakeAt !== undefined,
			within("the deadline", context),
		);
		await eventually(wakeAt, (stored) => stored === at);
		assert.equal(busy.value, 1);
		await harness.durable.abortTask(sleeper, context);
		await eventually(wakeAt, (stored) => stored === 0);
		await eventually(
			() => busy.value,
			(value) => value === 0,
		);
	});
	it("reports a task that can run outside a run as active: A's row pending and the worker busy until it ends", async () => {
		holdingAnew();
		// Its cleanup goes on as soon as it is aborted.
		holding.release.resolve();
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const worker = await workerOf(session);
		const harness = await worker.harness(context);
		const busy = await worker.host.registry(WorkerBusy, context);
		const row = async () => (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0];
		const pending = async () =>
			(await s.store.agents.pending.page({}, 100, context)).items.some((r) => r.agentThing === agent);
		// A task on the root conversation and no run (a compaction asked by hand on an idle conversation).
		const task = await harness.durable.commit(
			(tx) =>
				tx.createTask(Holder, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		await holding.entered.promise;
		await until(busy, (count) => count === 1, within("busy with the holder", context));
		await eventually(pending, (now) => now);
		const stored = await row();
		assert.deepEqual([stored?.busy, stored?.wakeAt], [0, 0], "no run, no wake: the task alone makes it pending");
		await harness.durable.abortTask(task, context);
		await eventually(pending, (now) => !now);
		await until(busy, (count) => count === 0, within("no task", context));
	});

	it("clears an older worker's active with its first whole report: A's row not pending, nothing else at work", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		// The row as a worker left it before a restart: a task that could run, nothing else.
		s.current.set(session, "old");
		const stale: Report = {
			kind: "whole",
			seq: 1,
			run: { kind: "idle" },
			busy: 0,
			conversations: [],
			lastMessageAt: ids.epochMs(0),
			answeredAt: ids.epochMs(0),
			wakeAt: null,
			active: true,
		};
		assert.equal((await s.store.report({ session, incarnation: "old", report: stale }, context)).kind, "applied");
		const pending = async () =>
			(await s.store.agents.pending.page({}, 100, context)).items.some((r) => r.agentThing === agent);
		assert.equal(await pending(), true);
		const worker = await workerOf(session);
		await eventually(
			async () => (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0],
			(now) => now?.incarnation === worker.host.incarnation,
		);
		await eventually(pending, (now) => !now);
	});

	// Astra, ERNDL-1250 core round 4: a clear the server applied, its answer lost, then the same deadline armed again
	// offline: nothing differed from the last answered report, so nothing was sent.
	it("sends a whole report after one whose answer didn't arrive: a sleep armed again at the same deadline reaches A", async (t) => {
		const session = await s.session("Robot");
		// The server's link to the worker, its answers withheld while `withheld`.
		let link: Link | undefined;
		let withheld = false;
		const accept = s.n.host.accept.bind(s.n.host);
		t.mock.method(
			s.n.host,
			"accept",
			(to: Link, ...rest: Parameters<typeof accept> extends [Link, ...infer R] ? R : never) => {
				link = to;
				const gated: Link = {
					send: (bytes) => {
						if (!withheld) to.send(bytes);
					},
					onMessage: (listener) => to.onMessage(listener),
					onClose: (listener) => to.onClose(listener),
					close: () => to.close(),
				};
				return accept(gated, ...rest);
			},
		);
		const worker = await workerOf(session);
		const harness = await worker.harness(context);
		const row = async () => (await s.store.agents.ofSession.page({ session }, 1, context)).items[0]!;
		const sleep = () =>
			harness.durable.commit(
				(tx) =>
					tx.createTask(FixedSleeper, null, {
						ownership: { kind: "conversation" },
						conversationId: ROOT_CONVERSATION_ID,
					}),
				context,
			);
		const first = await sleep();
		await eventually(row, (now) => now.wakeAt === AT);
		await new Promise<void>((resolve) => setImmediate(resolve));
		// The clear is applied; its answer never reaches the worker, whose link then drops.
		withheld = true;
		await harness.durable.abortTask(first, context);
		await eventually(row, (now) => now.wakeAt === 0);
		link!.close();
		await new Promise<void>((resolve) => setImmediate(resolve));
		withheld = false;
		const second = await sleep();
		await until(harness.deadline, (value) => value.wakeAt === AT, within("armed again", context));
		// The same worker linked again.
		const [up, down] = memoryLinkPair();
		worker.host.connect(up, { principal: { kind: "server" }, trusted: true }, context);
		s.n.host.accept(down, { principal: { kind: "worker", session }, trusted: true }, context);
		try {
			await eventually(row, (now) => now.wakeAt === AT);
		} finally {
			await harness.durable.abortTask(second, context);
		}
	});
});

// Mario, 2026-12-09: two sessions told to sleep 60 s showed unread while they slept: the step's message, saying what it
// does before its tool call, moved `answeredAt`, and unread ranked above working. The rail re-sorted at every step of a
// working session: a step moved `lastMessageAt`, its place in the lists.
describe("the reporter's answers", () => {
	it("moves answeredAt with a run's final answer only: a step and a long tool call read working, unread after", async () => {
		const session = await s.session("Robot");
		const slept = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
		const Sleep = plugin("test").thing("sleep", { version: 1, ticks: {}, input: obj({}) });
		const sleep = defineTool({
			name: "sleep_call",
			description: "Sleeps until the test releases it.",
			direct: true,
			replay: "safe",
			parameters: obj({}),
			execute: async () => {
				slept.entered.resolve();
				await slept.release.promise;
				return { output: [{ type: "text", text: "slept" }] };
			},
		});
		// The reporter alone of the sessions plugin, beside the world's stand-in settings and holding (the faux model).
		const reporter = defineFacet((host) => serveReporter(host));
		w = await harnessWorld(context, {
			session,
			server: s.n.host,
			settings: SETTINGS,
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Sleep.name]: [] }),
			facets: [{ name: SESSIONS, facet: reporter }, partFacet("test.sleep", Sleep, () => ({ tools: [sleep] }))],
		});
		s.current.set(session, w.host.incarnation);
		const harness = await w.harness(context);
		const things = await s.n.host.get(Things, {}, context);
		// The World's facts of the session, its summary this plugin's.
		const facts = async () => {
			const row = (await things.factsOf({ rows: [session] }, context))[0]!;
			return { ...row, summary: row.summary as SessionSummary | null };
		};
		const answeredAt = (row: Awaited<ReturnType<typeof facts>>) => row.summary?.answeredAt ?? 0;
		const ask = async (text: string) => {
			const id = await harness.submit(undefined, { text, requestId: text, author: SENDER }, context);
			return (await harness.durable.submission(id, context))!.wait(context);
		};
		// A first run's answer, read by its viewer.
		FAUX.setResponses([fauxAssistantMessage("Hello.")]);
		await ask("hi");
		const first = await eventually(facts, (row) => row.attention === "none" && answeredAt(row) > 0);
		const read = answeredAt(first);
		// The next run: a step saying what it does with a call of a long tool, then its final answer.
		// The step is stamped far ahead, so a step that moved the session's newest message would show.
		const stepAt = Date.now() + 3_600_000;
		FAUX.setResponses([
			fauxAssistantMessage([fauxText("Sleeping for 60 seconds."), fauxToolCall("sleep_call", {})], {
				stopReason: "toolUse",
				timestamp: stepAt,
			}),
			fauxAssistantMessage("Slept 60 seconds."),
		]);
		const asked = ask("sleep for 60 seconds");
		await slept.entered.promise;
		// The step is reported, the tool runs: working, the answer still the first; the input moved the session, the
		// step did not.
		const agent = await s.agentOf(session);
		await eventually(
			async () => (await s.store.conversations.ofAgentThing.page({ agentThing: agent }, 2, context)).items[0]?.run,
			(run) => run?.kind === "busy" && run.work?.step.kind === "tools",
		);
		const during = await eventually(facts, (row) => row.attention === "working" && row.touchedAt > first.touchedAt);
		assert.ok(during.touchedAt < stepAt);
		assert.equal(answeredAt(during), read);
		for (const mark of [read, read - 1]) {
			assert.equal(markOf({ ...during, marks: { [ReadAt.name]: mark } }), "working", `read at ${mark - read}`);
		}
		slept.release.resolve();
		await asked;
		// Ended: its final answer moved answeredAt; unread for a viewer who read the first, read for one who saw it.
		const after = await eventually(facts, (row) => row.attention === "none" && answeredAt(row) > read);
		assert.ok(after.touchedAt < stepAt);
		assert.equal(markOf({ ...after, marks: { [ReadAt.name]: read } }), "unread");
		assert.equal(markOf({ ...after, marks: { [ReadAt.name]: answeredAt(after) } }), "idle");
	});
});

describe("the reporter's locations", () => {
	// Astra, ERNDL-1250 non-core round: a move of an idle conversation reached the harness, but the agent thing's
	// `conversations` kept the old folder until something else was reported.
	it("reports a move of an idle conversation, with nothing else happening", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const worker = await workerOf(session);
		const harness = await worker.harness(context);
		const reported = async () =>
			(await s.store.conversations.ofAgentThing.page({ agentThing: agent }, 2, context)).items[0];
		await eventually(reported, (row) => row?.conversation === ROOT_CONVERSATION);
		const { location } = (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0]!;
		const to = { machine: location!.machine, folder: await s.folder("/work") };
		const ann = await s.n.person("Ann");
		await s.n.holding(ann, session, agent, (ref, ctx) =>
			ref.moveLocation!({ conversation: ROOT_CONVERSATION, location: to }, ctx),
		);
		await eventually(
			() => harness.location(ROOT_CONVERSATION, context),
			(at) => at?.folder === to.folder,
		);
		await eventually(reported, (row) => row?.location?.folder === to.folder);
	});
});

describe("the reporter's conversations", () => {
	it("reports a subagent A registers (its name on A's row), from the settings the worker follows", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const worker = await workerOf(session);
		const harness = await worker.harness(context);
		const child = await harness.durable.commit(async (tx) => {
			const taskId = await tx.createTask(Sleeper, null, {
				ownership: { kind: "conversation" },
				conversationId: ROOT_CONVERSATION_ID,
			});
			return (await tx.createConversation({ ownership: { kind: "task", taskId } })).id;
		}, context);
		const key = conversationKey(child);
		const keys = async () =>
			(await s.store.conversations.ofAgentThing.page({ agentThing: agent }, 10, context)).items.map(
				({ conversation }) => conversation,
			);
		await s.store.addAgent({ agentThing: agent, agent: { conversation: key, name: "helper" } }, context);
		await eventually(keys, (found) => found.includes(key) && found.includes(ROOT_CONVERSATION));
	});
});

describe("the reporter's main conversation", () => {
	it("reports the main conversation A names, follows a moved one and no longer the root", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const worker = await workerOf(session);
		const harness = await worker.harness(context);
		const row = async () => (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0];
		const keys = async () =>
			(await s.store.conversations.ofAgentThing.page({ agentThing: agent }, 10, context)).items.map(
				({ conversation, name }) => `${conversation} ${name}`,
			);
		await eventually(keys, (found) => found.join() === `${ROOT_CONVERSATION} main`);
		// A branch of the session's tree made main on A, as a switch will: the worker follows A's settings.
		const branch = await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		const moved = conversationKey(branch.id);
		await s.store.setMain({ agentThing: agent, conversation: moved }, context);
		assert.equal((await row())?.main, moved);
		await eventually(keys, (found) => found.join() === `${moved} main`);
	});
});

/** Lose the link and advance past the pair's loading grace (5 s, timed on a real clock in the harness tests). */
async function loseLink(t: TestContext, link: Link, holding: Holding, session: SessionId) {
	// Let the first report reach the server before closing its link. The worker has no more work or calls
	// to time out: mock only the disconnect, back on real timers before checking the withdrawal.
	await eventually(
		async () => (await s.store.agents.ofSession.page({ session }, 1, context)).items[0],
		(row) => row !== undefined && row.incarnation === s.current.get(session) && row.seq >= 1,
	);
	t.mock.timers.enable({ apis: ["setTimeout"] });
	link.close();
	await until(holding.here.state, (state) => state.kind === "loading", within("the pair loading", context));
	// Let every watcher of this publication see it and arm its timer before advancing the clock.
	await new Promise((resolve) => setImmediate(resolve));
	t.mock.timers.tick(5000);
	t.mock.timers.reset();
}

describe("the holding", () => {
	it("calls the parts with what the agent is given: an interface-wide part at its slot", async () => {
		const session = await s.session("Robot");
		const worker = await workerOf(session);
		const held = await worker.host.registry(HeldThings, context);
		const slot = interfaceSlot(Device.name, "test.parts");
		const holding = await until(
			held,
			(value) => (value?.things.get(slot)?.length ?? 0) > 0,
			within("the holding", context),
		);
		const [device] = holding!.things.get(slot)!;
		assert.deepEqual([device?.kind, device?.implements, device?.depth], [Local.name, Device.name, 1]);
		await eventually(
			() => called.devices,
			(things) => things.includes(device!.thing),
		);
		// Hidden in the session: the device leaves at once.
		await s.n.things.setSwitch(
			{ workspace: session, item: { kind: "thing", thing: device!.thing }, shown: false },
			context,
		);
		await until(held, (value) => value?.things.get(slot) === undefined, within("the hiding", context));
	});

	// Astra, ERNDL-1250 non-core round: a reference that went from live back to loading (its link lost) stayed listed
	// with its old grant. Since ERNDL-1547 the session's objects go down with it: the holding publishes nothing while
	// they are, and the harness withdraws once the loading grace passes (target §6, "The pair's transitions").
	it("withdraws every part once the worker's link is lost (the session's objects no longer live)", async (t) => {
		let link: Link | undefined;
		const accept = s.n.host.accept.bind(s.n.host);
		t.mock.method(
			s.n.host,
			"accept",
			(to: Link, ...rest: Parameters<typeof accept> extends [Link, ...infer R] ? R : never) => {
				link = to;
				return accept(to, ...rest);
			},
		);
		const session = await s.session("Robot");
		const worker = await workerOf(session);
		const held = await worker.host.registry(HeldThings, context);
		const slot = interfaceSlot(Device.name, "test.parts");
		const holding = await until(
			held,
			(value) => (value?.things.get(slot)?.length ?? 0) > 0,
			within("the holding", context),
		);
		const [device] = holding!.things.get(slot)!;
		const harness = await worker.harness(context);
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		const installed = async () => (await root.agent(context)).extensions.map(({ name }) => name);
		await eventually(installed, (names) => names.includes(slot));
		await loseLink(t, link!, holding!, session);
		await eventually(
			() => device!.ref.state.value.kind,
			(kind) => kind !== "live",
		);
		await eventually(installed, (names) => !names.includes(slot));
		assert.equal(held.value, holding, "nothing published while the session's objects are down");
	});
});

describe("reloads while in use", () => {
	it("the sessions plugin on the worker: the holding hands over, the settings and the reports go on", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const worker = await workerOf(session);
		const held = await worker.host.registry(HeldThings, context);
		const slot = interfaceSlot(Device.name, "test.parts");
		await until(held, (value) => (value?.things.get(slot)?.length ?? 0) > 0, within("the holding", context));
		await worker.reload(SESSIONS, context);
		await until(held, (value) => (value?.things.get(slot)?.length ?? 0) > 0, within("the holding again", context));
		const settings = await worker.host.registry(SessionSettings, context);
		const model = { provider: ids.thing("p1", ModelProviderV2), model: ids.model("m9"), thinking: "low" } as const;
		await s.store.setModel({ agentThing: agent, model }, context);
		await until(
			settings,
			(value) => known(value)?.model?.model === "m9",
			within("the model after the reload", context),
		);
		const harness = await worker.harness(context);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r-reload", author: SENDER }, context);
		await (await harness.durable.submission(id, context))!.wait(context);
		const things = await s.n.host.get(Things, {}, context);
		await eventually(
			async () => (await things.factsOf({ rows: [session] }, context))[0],
			(facts) => facts?.attention === "failed",
		);
	});

	it("the sessions plugin on the worker: its reporter goes on after the server's seq, so a sleep armed then is recorded", async (t) => {
		const session = await s.session("Robot");
		const worker = await workerOf(session);
		const harness = await worker.harness(context);
		const row = async () => (await s.store.agents.ofSession.page({ session }, 1, context)).items[0]!;
		await eventually(row, (now) => now.incarnation === worker.host.incarnation);
		// A long-lived worker's seq, far past what a restarted reporter counts from.
		const far = 100_000;
		const report: Report = {
			kind: "whole",
			seq: far,
			run: { kind: "idle" },
			busy: 0,
			conversations: [],
			lastMessageAt: ids.epochMs(0),
			answeredAt: ids.epochMs(0),
			wakeAt: null,
			active: false,
		};
		await s.store.report({ session, incarnation: worker.host.incarnation, report }, context);
		// The reads of A's rows from here: each report reads A's row once.
		let reads = 0;
		const all = StatementSync.prototype.all;
		t.mock.method(StatementSync.prototype, "all", function (this: StatementSync, ...args: Parameters<typeof all>) {
			if (this.sourceSQL.includes("pi.sessions.agents")) reads++;
			return all.apply(this, args);
		});
		await worker.reload(SESSIONS, context);
		const task = await harness.durable.commit(
			(tx) =>
				tx.createTask(Sleeper, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		const { wakeAt: at } = await until(
			harness.deadline,
			(value) => value.wakeAt !== undefined,
			within("the deadline", context),
		);
		const after = await eventually(row, (now) => now.wakeAt === at);
		// Answered behind once, then a whole report right after the server's seq: a few reads, never one per seq.
		assert.ok(after.seq > far, `${after.seq}`);
		assert.ok(reads < 50, `${reads} reads of A's rows`);
		await harness.durable.abortTask(task, context);
	});

	it("the sessions plugin on the server: the worker's settings and reports go on", async () => {
		s = await startServer();
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const worker = await workerOf(session);
		const settings = await worker.host.registry(SessionSettings, context);
		await until(settings, (value) => value !== undefined, within("the settings", context));
		await s.n.world.reload(SESSIONS, context);
		const model = { provider: ids.thing("p1", ModelProviderV2), model: ids.model("m8"), thinking: "low" } as const;
		await s.store.setModel({ agentThing: agent, model }, context);
		await until(
			settings,
			(value) => known(value)?.model?.model === "m8",
			within("the model after the reload", context),
		);
	});
});

describe("SessionStart", () => {
	it("is held by the server only", async () => {
		const session = await s.session("Robot");
		const worker = await workerOf(session);
		const state = (principal: PiRoamPrincipal) =>
			worker.host.root(
				async (ctx) => (await ctx.get(SessionStart, { session }, { readyTimeout: 500 })).state.value,
				context,
				{ principal },
			);
		assert.equal(((await state({ kind: "server" })) as RefState).kind, "live");
		await assert.rejects(state({ kind: "person", person: ids.person("p1"), name: "Ann" }));
	});
});

describe("the session's objects across a reload and an outage (Unit A review r1547a)", () => {
	/** A facet recording each call of an interface-wide part over the devices: the things and the objects it got. */
	const recording = () => {
		const calls: { readonly ids: readonly string[]; readonly here: object }[] = [];
		const facet = defineFacet((_host, self) =>
			thingHarness(self, Device, (things, objects) => {
				calls.push({ ids: things.map(({ thing }) => thing), here: objects.here });
				return {};
			}),
		);
		return { calls, facet };
	};

	/** Whether `worker`'s harness has the extension `name` installed (what the next request gets). */
	const installed = async (worker: HarnessWorld, name: string) => {
		const harness = await worker.harness(context);
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		return (await root.agent(context)).extensions.some((extension) => extension.name === name);
	};

	// Wait out the holding's real HAND_OVER_MS (5 s).
	it("keeps the old give through a hand-over until its pair is released, withdraws then, and gives the successor's pair once it publishes (Opus M2 a, Astra 1) (slow)", async () => {
		const session = await s.session("Robot");
		const worker = await workerOf(session);
		const slot = interfaceSlot(Device.name, "test.parts");
		const held = await worker.host.registry(HeldThings, context);
		const first = (await until(held, (v) => (v?.things.get(slot)?.length ?? 0) > 0, within("the holding", context)))!;
		const released = await first.here.state.watch(context);
		await eventually(
			() => installed(worker, slot),
			(has) => has,
		);
		// The sessions plugin reloads into a holding that publishes nothing yet: the old one hands over (its references
		// kept `HAND_OVER_MS`), the harness keeps its give meanwhile.
		await worker.reload(
			SESSIONS,
			context,
			defineFacet((host) =>
				contribute(host, "pi.sessions.holding", (self) => self.contribute(HeldThings, self.writable(undefined))),
			),
		);
		await until(held, (v) => v === undefined, within("the pending successor", context));
		assert.deepEqual(
			[first.here.state.value.kind, await installed(worker, slot)],
			["live", true],
			"kept during the hand-over",
		);
		// The old holding releases its references: everything is withdrawn, though no successor published.
		assert.equal((await released.closed).kind, "ended");
		await eventually(
			() => installed(worker, slot),
			(has) => !has,
		);
		// The real holding again: its own live pair is given.
		await worker.reload(SESSIONS, context, sessionsWorker);
		const next = (await until(
			held,
			(v) => (v?.things.get(slot)?.length ?? 0) > 0,
			within("the successor", context),
		))!;
		assert.notEqual(next.here, first.here);
		await eventually(
			() => installed(worker, slot),
			(has) => has,
		);
	});

	it("publishes nothing while the link is down and never gives a device hidden meanwhile (Opus M2 d, Astra)", async (t) => {
		let link: Link | undefined;
		const accept = s.n.host.accept.bind(s.n.host);
		t.mock.method(
			s.n.host,
			"accept",
			(to: Link, ...rest: Parameters<typeof accept> extends [Link, ...infer R] ? R : never) => {
				link = to;
				return accept(to, ...rest);
			},
		);
		const session = await s.session("Robot");
		const record = recording();
		const worker = await workerOf(session, undefined, {
			facets: [
				{ name: SESSIONS, facet: sessionsWorker },
				{ name: "test.parts", facet: parts },
				{ name: "test.record", facet: record.facet },
			],
		});
		const held = await worker.host.registry(HeldThings, context);
		const slot = interfaceSlot(Device.name, "test.record");
		const holding = (await until(
			held,
			(v) => (v?.things.get(slot)?.length ?? 0) > 0,
			within("the holding", context),
		))!;
		const device = holding.things.get(slot)![0]!;
		await eventually(
			() => record.calls.at(-1)?.ids ?? [],
			(seen) => seen.includes(device.thing),
		);
		await loseLink(t, link!, holding, session);
		await eventually(
			() => installed(worker, slot),
			(has) => !has,
		);
		record.calls.length = 0;
		await s.n.things.setSwitch(
			{ workspace: session, item: { kind: "thing", thing: device.thing }, shown: false },
			context,
		);
		assert.equal(held.value, holding, "nothing published while the session's objects are down");
		const [up, down] = memoryLinkPair();
		worker.host.connect(up, { principal: { kind: "server" }, trusted: true }, context);
		s.n.host.accept(down, { principal: { kind: "worker", session }, trusted: true }, context);
		await until(
			held,
			(v) => v !== holding && v?.things.get(slot) === undefined,
			within("the change published", context),
		);
		await eventually(
			() => installed(worker, slot),
			(has) => has,
		);
		assert.ok(record.calls.length > 0);
		assert.deepEqual(
			record.calls.filter(({ ids: given }) => given.includes(device.thing)),
			[],
		);
	});

	// Wait out both FIRST_SET_MS (4 s) and the harness's READY_MS (10 s).
	it("publishes nothing and calls no part while the session's objects never go live; a submit goes on after the bound (Opus M2 b) (slow)", async () => {
		const session = await s.session("Robot");
		// Its own agents' row unset: neither their workspace nor their agent thing admits them.
		await s.n.things.unsetRole({ workspace: session, party: { kind: "agent", session } }, context);
		const record = recording();
		const worker = await workerOf(session, undefined, {
			facets: [
				{ name: SESSIONS, facet: sessionsWorker },
				{ name: "test.record", facet: record.facet },
			],
		});
		const held = await worker.host.registry(HeldThings, context);
		const harness = await worker.harness(context);
		// Past the first set's timer (`FIRST_SET_MS`, for the things only): still nothing.
		const id = await harness.submit(undefined, { text: "hi", requestId: "r-never", author: SENDER }, context);
		assert.equal(held.value, undefined, "nothing published");
		assert.deepEqual(record.calls, [], "no part called");
		assert.ok(id !== undefined, "the submit went on after the ready bound");
	});
});
