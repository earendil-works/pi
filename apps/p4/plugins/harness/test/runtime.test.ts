// The harness on a session's worker (`runtime.ts`, `worker.ts`; target §6, §19): Durable opened on the worker's store,
// paused, with the root conversation; work resumes once what the agent holds is applied and ready (no holding given:
// at once); a submit reaches the model the session chose; the always-installed extensions are in every conversation;
// the worker counts busy while a sleep's deadline isn't acknowledged; tool results' images are fitted before they are
// stored.

import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { deflateSync } from "node:zlib";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	defineThing,
	local,
	obj,
	until,
	untilAborted,
	type Writable,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	againWhen,
	chord,
	defineExtension,
	defineTask,
	defineTool,
	type Extension,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	type HarnessPart,
	HarnessPlugins,
	type OpenHarness,
	ROOT_CONVERSATION_ID,
	SessionHarness,
	type SubmissionId,
	thingHarness,
	WorkerBusy,
} from "@earendil-works/p4/v1/worker";
import { collected } from "../../../test/until.ts";
import runnerWorker from "../../runner/worker.ts";
import { READY_MS } from "../runtime.ts";
import {
	FAUX,
	HARNESS,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	LOGIN,
	LoginKind,
	partFacet,
	SETTINGS,
	type WorldOptions,
} from "./world.ts";

let world: HarnessWorld | undefined;

afterEach(async () => {
	await world?.close(context);
	world = undefined;
});

/** Whether Durable's scheduling runs (work resumed). */
const scheduling = async (w: HarnessWorld) => (await (await w.harness(context)).durable.inspect(context)).scheduling;

describe("opening and resuming", () => {
	it("opens Durable with the root conversation and resumes at once when nothing gives a holding", async () => {
		world = await harnessWorld(context, { session: false });
		const harness = await world.harness(context);
		assert.ok(await harness.durable.conversation(ROOT_CONVERSATION_ID, context));
		await waitFor(async () => (await scheduling(world!)) === "running");
	});

	it("resumes only once the holding published and the session's settings are known", async () => {
		world = await harnessWorld(context);
		await world.harness(context);
		await settledFor(30);
		assert.equal(await scheduling(world), "paused");
		world.hold(holdingOf({ [LoginKind.name]: [LOGIN] }));
		await settledFor(30);
		assert.equal(await scheduling(world), "paused");
		world.settle(SETTINGS);
		await waitFor(async () => (await scheduling(world!)) === "running");
	});
});

describe("a submit", () => {
	it("reaches the model the session chose, through the login the agent holds", async () => {
		world = await harnessWorld(context, { holding: holdingOf({ [LoginKind.name]: [LOGIN] }), settings: SETTINGS });
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("hello")]);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r1" }, context);
		const settled = await (await harness.durable.submission(id, context))!.wait(context);
		assert.equal(settled.status, "done");
	});
});

describe("the always-installed extensions", () => {
	it("are installed in every conversation before work resumes", async () => {
		const plugin = defineFacet((_host, self) =>
			self.contribute(HarnessPlugins, [defineExtension({ name: "test.dispatcher" })]),
		);
		world = await harnessWorld(context, { facets: [{ name: "test.plugin", facet: plugin }] });
		const harness = await world.harness(context);
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		const names = (await root.agent(context)).extensions.map(({ name }) => name);
		assert.ok(names.includes("test.dispatcher"));
		assert.ok(names.indexOf("fit-images") < names.indexOf("test.dispatcher"));
		assert.equal(await scheduling(world), "paused");
	});

	it("follow their contributions: one added later appends, one gone is uninstalled", async () => {
		let given: Writable<readonly Extension[]> | undefined;
		const plugin = defineFacet((host) =>
			contribute(host, "test.dispatchers", (object) => {
				given = object.writable<readonly Extension[]>([defineExtension({ name: "test.first" })]);
				object.contribute(HarnessPlugins, given);
			}),
		);
		world = await harnessWorld(context, { session: false, facets: [{ name: "test.plugin", facet: plugin }] });
		const harness = await world.harness(context);
		given!.set([defineExtension({ name: "test.first" }), defineExtension({ name: "test.later" })]);
		await waitFor(async () => (await extensions(harness)).some(({ name }) => name === "test.later"));
		assert.deepEqual((await extensions(harness)).map(({ name }) => name).slice(-2), ["test.first", "test.later"]);
		given!.set([]);
		await waitFor(async () => !(await extensions(harness)).some(({ name }) => name.startsWith("test.")));
	});
});

/** A task that sleeps until an hour from now, then ends. */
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

describe("busy", () => {
	it("counts busy while a sleep's deadline isn't acknowledged, idle once it is", async () => {
		const plugin = defineFacet((_host, self) =>
			self.contribute(HarnessPlugins, [defineExtension({ name: "test.sleeps", tasks: [Sleeper] })]),
		);
		world = await harnessWorld(context, {
			session: false,
			facets: [{ name: "test.plugin", facet: plugin }],
		});
		const harness = await world.harness(context);
		const busy = await world.host.registry(WorkerBusy, context);
		await harness.durable.commit(
			(tx) =>
				tx.createTask(Sleeper, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		const at = await until(harness.deadline, (value) => value !== undefined, context);
		await waitFor(async () => busy.value === 1);
		harness.acknowledged(at);
		await waitFor(async () => busy.value === 0);
		harness.acknowledged(undefined);
		await waitFor(async () => busy.value === 1);
	});
});

/** A tool that returns a 3000x2000 PNG (and a damaged one). */
const Screens = defineThing("test.screens", { version: 1, ticks: {}, input: obj({}) });
const shot = defineTool({
	name: "screens_shot",
	description: "Takes a screenshot.",
	parameters: obj({}),
	execute: async () => ({
		output: [
			{ type: "image", data: png(3000, 2000).toString("base64"), mimeType: "image/png" },
			{ type: "image", data: Buffer.from("not a png").toString("base64"), mimeType: "image/png" },
		],
	}),
});

describe("images", () => {
	it("fits a tool result's images before they are stored, leaving a damaged one out with a note", async () => {
		world = await harnessWorld(context, {
			holding: holdingOf({ [LoginKind.name]: [LOGIN], [Screens.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.screens", Screens, () => ({ tools: [shot] }))],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([
			fauxAssistantMessage([fauxToolCall("screens_shot", {})], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		const id = await harness.submit(undefined, { text: "shoot", requestId: "r2" }, context);
		assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		const { messages } = await root.context(context);
		const result = messages.find((message) => message.role === "toolResult");
		assert.ok(result !== undefined && result.role === "toolResult");
		const images = result.content.filter((part) => part.type === "image");
		assert.equal(images.length, 1);
		const [width, height] = pngSize(Buffer.from(images[0]!.data, "base64"));
		assert.ok(width <= 2000 && height <= 2000, `${width}x${height}`);
	});
});

/** A kind whose part gives one tool, `tools_run`. */
const Tools = defineThing("test.tools", { version: 1, ticks: {}, input: obj({}) });

/** How often the `Tools` facet's setup ran: each run (a load, a reload) is a new version of its code. */
let generation = 0;

/** Lets the running `tools_run` call end; resolved once a call entered. */
let gate = Promise.withResolvers<void>();
let entered = Promise.withResolvers<void>();

/**
 * The `Tools` facet: each setup is a new version of its code, whose `tools_run` answers its version once the test opens
 * the gate (or at once with `waits: false`), and settles when its call is aborted.
 */
const toolsFacet = (waits = true) => ({
	name: "test.tools",
	facet: defineFacet((_host, self) => {
		const version = ++generation;
		const run = defineTool({
			name: "tools_run",
			description: "Runs.",
			parameters: obj({}),
			execute: async (_args, _api, ctx) => {
				entered.resolve();
				if (waits) await Promise.race([gate.promise, untilAborted(ctx)]);
				return { output: [{ type: "text", text: `v${version}` }] };
			},
		});
		thingHarness(self, Tools, () => ({ tools: [run] }));
	}),
});

/** The texts of the root conversation's tool results and its last assistant message. */
async function transcript(harness: OpenHarness) {
	const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
	const { messages } = await root.context(context);
	const texts = (role: string) => {
		const found: string[] = [];
		for (const message of messages) {
			if (message.role !== role) continue;
			if (typeof message.content === "string") found.push(message.content);
			else for (const part of message.content) if (part.type === "text") found.push(part.text);
		}
		return found;
	};
	return { results: texts("toolResult"), answers: texts("assistant") };
}

/** The extensions of the root conversation, in order. */
async function extensions(harness: OpenHarness) {
	const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
	return (await root.agent(context)).extensions;
}

/** A world holding the login and `Tools`, with the facet `toolsFacet(waits)` and `facets`. */
const toolsWorld = (options: { waits?: boolean; at?: string; facets?: WorldOptions["facets"] } = {}) =>
	harnessWorld(context, {
		holding: holdingOf({ [LoginKind.name]: [LOGIN], [Tools.name]: [] }),
		settings: SETTINGS,
		facets: [toolsFacet(options.waits), ...(options.facets ?? [])],
		...(options.at === undefined ? {} : { at: options.at }),
	});

/** Submits a turn whose model calls `tools_run` once, then answers "done". */
async function submitRun(harness: OpenHarness, requestId: string) {
	gate = Promise.withResolvers<void>();
	entered = Promise.withResolvers<void>();
	FAUX.setResponses([
		fauxAssistantMessage([fauxToolCall("tools_run", {})], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("done")]),
	]);
	return await harness.submit(undefined, { text: "run", requestId }, context);
}

/** The settled status of submission `id`. */
async function settled(harness: OpenHarness, id: SubmissionId) {
	return (await (await harness.durable.submission(id, context))!.wait(context)).status;
}

describe("reloads while in use", () => {
	it("a kind's plugin mid-call: its extension replaced in place, the running call finishing on the old code", async () => {
		world = await toolsWorld();
		const harness = await world.harness(context);
		const id = await submitRun(harness, "r-kind");
		await entered.promise;
		const before = await extensions(harness);
		const old = before.find(({ name }) => name === Tools.name);
		await world.reload("test.tools", context);
		await waitFor(async () => (await extensions(harness)).find(({ name }) => name === Tools.name) !== old);
		const after = await extensions(harness);
		assert.deepEqual(
			after.map(({ name }) => name),
			before.map(({ name }) => name),
		);
		assert.ok(after.every((extension, i) => extension === before[i] || extension.name === Tools.name));
		gate.resolve();
		assert.equal(await settled(harness, id), "done");
		const { results, answers } = await transcript(harness);
		assert.deepEqual(results, [`v${generation - 1}`]);
		assert.equal(answers.at(-1), "done");
	});

	it("the harness plugin mid-run: the old Durable closed, the new one resuming the run to its answer", async () => {
		world = await toolsWorld();
		const old = await world.harness(context);
		const id = await submitRun(old, "r-harness");
		await entered.promise;
		const { durable } = old;
		await world.reload(HARNESS.name, context);
		const registry = await world.host.registry(SessionHarness, context);
		const renewed = (await until(registry, (value) => value !== undefined && value !== old, context))!;
		await assert.rejects(durable.inspect(context));
		assert.equal(await settled(renewed, id), "done");
		assert.equal((await transcript(renewed)).answers.at(-1), "done");
	});

	it("the things plugin: the kinds' extensions stay, and a submit after it runs", async () => {
		world = await toolsWorld({ waits: false });
		const harness = await world.harness(context);
		const before = (await extensions(harness)).map(({ name }) => name);
		await world.reload("@earendil-works/p4-things", context);
		const id = await submitRun(harness, "r-things");
		assert.equal(await settled(harness, id), "done");
		assert.deepEqual(
			(await extensions(harness)).map(({ name }) => name),
			before,
		);
	});
});

describe("a tool's Chord calls", () => {
	it("run as the session's worker: every phase context carries the worker's host", async () => {
		const Who = defineThing("test.who", { version: 1, ticks: {}, input: obj({}) });
		const who = defineTool({
			name: "who_am_i",
			description: "Answers who the tool acts as.",
			parameters: obj({}),
			execute: async (_args, _api, ctx) => ({
				output: [{ type: "text", text: await chord(async (scope) => JSON.stringify(scope.principal), ctx) }],
			}),
		});
		world = await harnessWorld(context, {
			holding: holdingOf({ [LoginKind.name]: [LOGIN], [Who.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.who", Who, () => ({ tools: [who] }))],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([
			fauxAssistantMessage([fauxToolCall("who_am_i", {})], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		const id = await harness.submit(undefined, { text: "who", requestId: "r-who" }, context);
		assert.equal(await settled(harness, id), "done");
		assert.deepEqual(
			(await transcript(harness)).results.map((text) => JSON.parse(text)),
			[{ kind: "worker", session: "s1" }],
		);
	});
});

/** A task that sleeps 300 ms, then ends: stored across a restart, it can run only where its extension is installed. */
const Napper = defineTask<null, { phase: "nap" } | { phase: "end" }, null>({
	name: "test.napper",
	version: 1,
	initial: () => ({ phase: "nap" }),
	phases: {
		nap: (_task, runtime, ctx) => runtime.sleepUntil(runtime.now() + 300, { phase: "end" }, ctx),
		end: (_task, runtime, ctx) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), ctx),
	},
	abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
});

/** A `HarnessPlugins` extension with the napper's task. */
const napping = {
	name: "test.napping",
	facet: defineFacet((_host, self) =>
		self.contribute(HarnessPlugins, [defineExtension({ name: "test.napping", tasks: [Napper] })]),
	),
};

describe("a worker restart", () => {
	it("resumes the stored run to its answer, and a subagent's stored task of an always-installed extension", async () => {
		const first = await toolsWorld({ facets: [napping] });
		world = first;
		const harness = await first.harness(context);
		// A subagent's conversation, owned by a task of the root; the napper runs in it.
		const { child, napper } = await harness.durable.commit(async (tx) => {
			const owner = await tx.createTask(Sleeper, null, {
				ownership: { kind: "conversation" },
				conversationId: ROOT_CONVERSATION_ID,
			});
			const child = (await tx.createConversation({ ownership: { kind: "task", taskId: owner } })).id;
			const napper = await tx.createTask(Napper, null, {
				ownership: { kind: "conversation" },
				conversationId: child,
			});
			return { child, napper };
		}, context);
		const names = (await (await harness.durable.conversation(child, context))!.agent(context)).extensions.map(
			({ name }) => name,
		);
		assert.ok(names.includes("test.napping") && names.includes("fit-images"), names.join());
		const id = await submitRun(harness, "r-restart");
		await entered.promise;
		await first.stop(context);
		world = await toolsWorld({ facets: [napping], at: first.path });
		try {
			const resumed = await world.harness(context);
			assert.equal(await settled(resumed, id), "done");
			assert.equal((await transcript(resumed)).answers.at(-1), "done");
			await waitFor(async () => {
				const task = await resumed.durable.commit((tx) => tx.task(napper), context);
				return task?.state.status === "terminal";
			});
		} finally {
			await first.close(context);
		}
	});
});

describe("deadlines at a restart", () => {
	it("resume nothing before work resumes: a due sleep waits for the holding", async () => {
		const first = await harnessWorld(context, { session: false, facets: [napping] });
		world = first;
		const harness = await first.harness(context);
		const napper = await harness.durable.commit(
			(tx) =>
				tx.createTask(Napper, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		await until(harness.deadline, (value) => value !== undefined, context);
		await first.stop(context);
		world = await harnessWorld(context, { facets: [napping], at: first.path });
		try {
			const resumed = await world.harness(context);
			const status = async () => (await resumed.durable.commit((tx) => tx.task(napper), context))?.state.status;
			// Past the nap's deadline, with no holding yet: the sleep stays.
			await settledFor(500);
			assert.equal(await status(), "sleeping");
			world.hold(holdingOf({}));
			world.settle(SETTINGS);
			await waitFor(async () => (await status()) === "terminal");
		} finally {
			await first.close(context);
		}
	});
});

describe("the ready bound", () => {
	it("goes on past READY_MS when a part never gets ready, and reports it", { timeout: 30_000 }, async () => {
		const reported: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => void reported.push(args.join(" ")));
		const Stuck = defineThing("test.stuck", { version: 1, ticks: {}, input: obj({}) });
		world = await harnessWorld(context, {
			holding: holdingOf({ [LoginKind.name]: [LOGIN], [Stuck.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.stuck", Stuck, () => ({ ready: () => new Promise<void>(() => {}) }))],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("late")]);
		const started = performance.now();
		const id = await harness.submit(undefined, { text: "hi", requestId: "r-late" }, context);
		assert.ok(performance.now() - started >= READY_MS - 100);
		assert.equal(await settled(harness, id), "done");
		assert.ok(
			reported.some((line) => line.includes(`the parts not ready in ${READY_MS} ms`)),
			reported.join("\n"),
		);
		mock.restoreAll();
	});

	it("keeps the caller's own cancellation one", async () => {
		const Stuck = defineThing("test.stuck", { version: 1, ticks: {}, input: obj({}) });
		world = await harnessWorld(context, {
			holding: holdingOf({ [Stuck.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.stuck", Stuck, () => ({ ready: () => new Promise<void>(() => {}) }))],
		});
		const harness = await world.harness(context);
		const cancelled = withAbortSignal(AbortSignal.timeout(50), context);
		await assert.rejects(harness.submit(undefined, { text: "hi", requestId: "r-cancel" }, cancelled));
	});
});

/** The runner plugin on the worker: it stops the worker once idle for its idle time. */
const RUNNER = { name: "@earendil-works/p4-runner", facet: runnerWorker };

describe("the runner's idle stop", () => {
	it("waits while a sleep's deadline isn't acknowledged, and stops the worker once it is", async () => {
		const plugin = defineFacet((_host, self) =>
			self.contribute(HarnessPlugins, [defineExtension({ name: "test.sleeps", tasks: [Sleeper] })]),
		);
		const idleMs = 100;
		world = await harnessWorld(context, {
			session: false,
			idleMs,
			facets: [{ name: "test.plugin", facet: plugin }, RUNNER],
		});
		const harness = await world.harness(context);
		await harness.durable.commit(
			(tx) =>
				tx.createTask(Sleeper, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		const at = await until(harness.deadline, (value) => value !== undefined, context);
		// Several idle times pass with every task parked: the unacknowledged deadline keeps the worker.
		await settledFor(idleMs * 5);
		assert.equal(world.closes(), 0);
		harness.acknowledged(at);
		await waitFor(async () => world!.closes() === 1);
	});
});

/** A source a part follows (`againWhen`): a writable of a host-lifetime object, served on the test worker. */
const Source = local("test.source", { version: 1, params: {}, members: {} });

/** A kind whose part follows `Source` and holds it through the session. */
const Followed = defineThing("test.followed", { version: 1, ticks: {}, input: obj({}) });

describe("GC", () => {
	/** What the parts gave, weakly: per call of the part, its result, tool, `again`'s refresh and the session. */
	let given: { result: WeakRef<object>; tool: WeakRef<object>; refresh?: WeakRef<object>; session: WeakRef<object> }[];
	/** The source's writable, once served. */
	let source: Writable<number> | undefined;
	/** The reference the part held through the session. */
	let held: WeakRef<object> | undefined;

	const followed = {
		name: "test.followed",
		facet: defineFacet((host, self) => {
			host.serve(Source, (_params, object) => {
				source = object.writable(0);
				return {};
			});
			thingHarness(self, Followed, (_things, session) => {
				const tool = defineTool({
					name: "followed_read",
					description: "Reads.",
					parameters: obj({}),
					execute: async () => ({ output: [] }),
				});
				const entry: (typeof given)[number] = {
					result: new WeakRef({}),
					tool: new WeakRef(tool),
					session: new WeakRef(session),
				};
				const result: HarnessPart = {
					tools: [tool],
					...(source === undefined
						? {}
						: {
								again: (refresh: () => void) => {
									entry.refresh = new WeakRef(refresh);
									held ??= new WeakRef(session.hold(Source, {}, context));
									return againWhen([source!], (value) => value)(refresh);
								},
							}),
				};
				entry.result = new WeakRef(result);
				given.push(entry);
				return result;
			});
		}),
	};

	it("lets go of what a kind gave before, its watch included, once it is given again", async () => {
		given = [];
		world = await harnessWorld(context, {
			holding: holdingOf({ [Followed.name]: [] }),
			settings: SETTINGS,
			facets: [followed],
		});
		await world.harness(context);
		await world.host.get(Source, {}, context);
		world.hold(holdingOf({ [Followed.name]: [LOGIN] }));
		await waitFor(async () => given.some(({ refresh }) => refresh !== undefined));
		const first = given.at(-1)!;
		// A change of what it follows gives the kind again: the first give's result, tool and watch are let go.
		source!.set(1);
		await waitFor(async () => given.at(-1) !== first);
		assert.ok(await collected([first.result, first.tool, first.refresh!]));
	});

	it("lets go of the harness, its session object and what the session held once the worker closes", async () => {
		given = [];
		world = await harnessWorld(context, {
			holding: holdingOf({ [Followed.name]: [] }),
			settings: SETTINGS,
			facets: [followed],
		});
		const harness = new WeakRef(await world.harness(context));
		await world.host.get(Source, {}, context);
		world.hold(holdingOf({ [Followed.name]: [LOGIN] }));
		await waitFor(async () => held !== undefined);
		const refs = [harness, held!, ...given.flatMap(({ result, session }) => [result, session])];
		await world.close(context);
		world = undefined;
		source = undefined;
		held = undefined;
		assert.ok(await collected(refs));
	});
});

/** Polls `done` until it holds (each 10 ms, at most 5 s). */
async function waitFor(done: () => Promise<boolean>): Promise<void> {
	const deadline = Date.now() + 5000;
	while (!(await done())) {
		if (Date.now() > deadline) throw new Error("waitFor: never held");
		await settledFor(10);
	}
}

/** Lets `ms` pass (a test's settling time, never a gate on work). */
const settledFor = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A solid grey PNG of `width` x `height`. */
function png(width: number, height: number): Buffer {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
		const out = Buffer.alloc(body.length + 8);
		out.writeUInt32BE(data.length, 0);
		body.copy(out, 4);
		out.writeUInt32BE(crc(body), body.length + 4);
		return out;
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 0, 0, 0, 0], 8); // 8-bit grey
	const row = Buffer.alloc(width + 1, 0x80);
	row[0] = 0;
	const raw = Buffer.concat(Array.from({ length: height }, () => row));
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(raw)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

/** A PNG's or JPEG's size from its header. */
function pngSize(bytes: Buffer): [number, number] {
	if (bytes[0] === 0x89) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
	// JPEG: the first start-of-frame marker holds height, then width.
	for (let i = 2; i < bytes.length; ) {
		const marker = bytes[i + 1]!;
		const length = bytes.readUInt16BE(i + 2);
		if (marker >= 0xc0 && marker <= 0xc3) return [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)];
		i += 2 + length;
	}
	throw new Error("no image size");
}

/** PNG's CRC-32. */
function crc(bytes: Buffer): number {
	let c = ~0;
	for (const byte of bytes) {
		c ^= byte;
		for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
	}
	return ~c >>> 0;
}
