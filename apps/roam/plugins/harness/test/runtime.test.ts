// The harness on a session's worker (`runtime.ts`, `worker.ts`; target §6, §19): Durable opened on the worker's store,
// paused, with the root conversation; work resumes once what the agent holds is applied and ready (no holding given:
// at once); a submit reaches the model the session chose, its request naming Pi Roam, and as its own entry takes none
// of the kinds the transcript draws itself; the always-installed extensions are in every conversation;
// the worker counts busy while a sleep is armed; a worker opened on a crash's store mid-run has Durable's open read
// its settings without a report; tool results' images are fitted before they are stored; a kind's hooks
// apply while one of its things is held (a block, target §12's gate as a part, a let go waking a parked call to be
// checked again, install order, a running phase keeping its hooks, an image an `afterTool` returns fitted, a throwing
// `afterTool` reported, a throwing `beforeTool` a block).
// The stand-ins use one server: each worker has its own session and store, and reloads only worker facets.
// A case reaching the server to change grants or reload things gets its own server (`ownWorld`).

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, before, describe, it, mock } from "node:test";
import { deflateSync } from "node:zlib";
import { createContextKey, withContextValue } from "@earendil-works/chord/context";
import {
	bool,
	type Context,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	isChordError,
	obj,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type Reference,
	str,
	until,
	untilAborted,
	type Writable,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import {
	builtInPlugin,
	ids,
	pluginFacet,
	ROOT_CONVERSATION,
	refused,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	AgentDoc,
	type Conversation,
	type ConversationId,
	chord,
	createCodingTools,
	defineExtension,
	defineSignal,
	defineTask,
	type Extension,
	fauxAssistantMessage,
	fauxProvider,
	fauxText,
	fauxToolCall,
	hold,
	hook,
	LiveDoc,
	ROOT_CONVERSATION_ID,
	type SubmissionId,
	ToolTask,
	type Tx,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { type SessionsServer, sessionsServer } from "../../../test/sessions-server.ts";
import { collected, eventually } from "../../../test/until.ts";
import { againWhen } from "../again-when.ts";
import { type ConversationKey, conversationKey, type ExpandedMention, INPUT_ENTRY } from "../contract.ts";
import {
	HarnessPlugins,
	HarnessSettings,
	HeldThings,
	type KnownSettings,
	type OpenHarness,
	type RunSettings,
	SessionHarness,
	SessionSettings,
} from "../contract.worker.ts";
import type { HarnessPart, HeldThing, SessionObjects } from "../harness-part.ts";
import { defineTool } from "../harness-part.ts";
import { AppliedHolding, LOADING_MS } from "../pair.ts";
import { READY_MS } from "../runtime.ts";
import { ConversationSettings } from "../settings.ts";
import { interfaceSlot, thingHarness } from "../thing-harness.ts";
import { thingTools } from "../thing-tools.ts";
import {
	CHOICE,
	FAUX,
	HARNESS,
	type HarnessWorld,
	holdingOf,
	ModelProviderKind,
	harnessWorld as ownWorld,
	PROVIDER,
	partFacet,
	SENDER,
	SETTINGS,
	type WorldOptions,
} from "./world.ts";

const testNames = plugin("test");

let server: SessionsServer;
let world: HarnessWorld | undefined;

before(async () => {
	server = await sessionsServer(context, [], "none");
});

after(() => server?.close());

/** Without a stand-in the fixture itself holds the pair, which needs its own server. */
async function harnessWorld(
	ctx: Context,
	options: Omit<WorldOptions, "server" | "session"> = {},
): Promise<HarnessWorld> {
	if (options.standIn === false) return ownWorld(ctx, options);
	return ownWorld(ctx, { ...options, server: server.n.host, session: await server.session("Test") });
}

afterEach(async () => {
	await world?.close(context);
	world = undefined;
});

/** One conversation's own choices in the session's settings. */
type Own = NonNullable<ReturnType<KnownSettings["conversations"]["get"]>>;

/** A caller's own value in its context (a GC case's marker). */
const CALLER = createContextKey<object>("test caller");

/** A model provider the models get later (its thing's id is its provider's name). */
const LATE = ids.thing("late-1", ModelProvider);

/** Whether Durable's scheduling runs (work resumed). */
const scheduling = async (w: HarnessWorld) => (await (await w.harness(context)).durable.inspect(context)).scheduling;

describe("opening and resuming", () => {
	it("opens Durable with the root conversation and resumes at once when nothing gives a holding", async () => {
		world = await harnessWorld(context, { standIn: false });
		const harness = await world.harness(context);
		assert.ok(await harness.durable.conversation(ROOT_CONVERSATION_ID, context));
		await eventually(
			() => scheduling(world!),
			(state) => state === "running",
		);
	});

	it("resumes only once the holding published and the first settings applied, in either order", async () => {
		for (const holdingFirst of [true, false]) {
			world = await harnessWorld(context);
			await world.harness(context);
			await turn();
			assert.equal(await scheduling(world), "paused");
			if (holdingFirst) world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER] }));
			else world.settle(SETTINGS);
			await turn();
			assert.equal(await scheduling(world), "paused");
			if (holdingFirst) world.settle(SETTINGS);
			else world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER] }));
			await eventually(
				() => scheduling(world!),
				(state) => state === "running",
			);
			await world.close(context);
			world = undefined;
		}
	});
});

describe("a worker's first input", () => {
	for (const order of [
		"settings first",
		"holding first",
		"settings a turn later",
		"settings after the submit",
	] as const)
		it(`runs on the session's model whatever order the holding and the settings come in: ${order}`, async () => {
			// Opus's H and Astra's must 1 (review round 4): the first message ended `unanswered/no_model`.
			world = await harnessWorld(context);
			const harness = await world.harness(context);
			const held = holdingOf({ [ModelProviderKind.name]: [PROVIDER] });
			FAUX.setResponses([fauxAssistantMessage("hello")]);
			let submitting: Promise<SubmissionId> | undefined;
			if (order === "settings after the submit") {
				world.hold(held);
				submitting = harness.submit(undefined, { text: "hi", requestId: "r-first", author: SENDER }, context);
				await turn();
				world.settle(SETTINGS);
			} else if (order === "settings first") {
				world.settle(SETTINGS);
				world.hold(held);
			} else {
				world.hold(held);
				if (order === "settings a turn later") await turn();
				world.settle(SETTINGS);
			}
			submitting ??= harness.submit(undefined, { text: "hi", requestId: "r-first", author: SENDER }, context);
			assert.equal(await settled(harness, await submitting), "done");
		});

	it("names Pi Roam in its model request's identity, its attribution pi's", async () => {
		world = await harnessWorld(context);
		const harness = await world.harness(context);
		const seen: { client: string | undefined; attribution: string | undefined }[] = [];
		FAUX.setResponses([
			(_context, options) => {
				seen.push({ client: options?.identity?.client, attribution: options?.identity?.attribution?.name });
				return fauxAssistantMessage("ok");
			},
		]);
		world.settle(SETTINGS);
		world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER] }));
		const id = await harness.submit(undefined, { text: "hi", requestId: "r-identity", author: SENDER }, context);
		assert.equal(await settled(harness, id), "done");
		assert.deepEqual(seen, [{ client: "pi-roam", attribution: "pi" }]);
	});

	it("after a restart, runs on a model changed while the worker was down", async () => {
		// Astra's repro (review round 4): the first answer came from the old model.
		const first = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
		});
		world = first;
		const root = (await (await first.harness(context)).durable.conversation(ROOT_CONVERSATION_ID, context))!;
		await eventually(
			() => root.agent(context),
			(agent) => agent.model?.modelId === "m1",
		);
		await first.stop(context);
		world = await harnessWorld(context, { at: first.path });
		try {
			const harness = await world.harness(context);
			const seen: string[] = [];
			FAUX.setResponses([
				(_context, _options, _state, model) => {
					seen.push(model.id);
					return fauxAssistantMessage("ok");
				},
			]);
			const submitting = harness.submit(
				undefined,
				{ text: "after", requestId: "r-restart", author: SENDER },
				context,
			);
			world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER] }));
			await turn();
			world.settle({
				...SETTINGS,
				conversations: new Map([[ROOT_CONVERSATION, { model: { ...CHOICE, model: ids.model("m2") } }]]),
			});
			assert.equal(await settled(harness, await submitting), "done");
			assert.deepEqual(seen, ["m2"]);
		} finally {
			await world.stop(context);
			await first.close(context);
		}
	});

	it("waits for a model provider given while it waited for the settings: its ready, then the settings again", async () => {
		// Astra's must 1 (review round 5): the give's ready was never asked and the first input ended `no_model`.
		const Late = testNames.thing("late", { version: 1, ticks: {}, input: obj({}) });
		const late = fauxProvider({ provider: LATE, models: [{ id: "m1" }] });
		const given = Promise.withResolvers<void>();
		const loaded = Promise.withResolvers<void>();
		let offered = false;
		let refresh: (() => void) | undefined;
		const askedReady = Promise.withResolvers<void>();
		let readies = 0;
		world = await harnessWorld(context, {
			holding: holdingOf({}),
			facets: [
				partFacet("test.late", Late, (things) => {
					if (things.length === 0) return {};
					given.resolve();
					return {
						providers: offered ? [late.provider] : [],
						again: (asked) => {
							refresh = asked;
							return () => {};
						},
						ready: () => {
							askedReady.resolve();
							readies++;
							return loaded.promise;
						},
					};
				}),
			],
		});
		try {
			const harness = await world.harness(context);
			// The submit is in the settings wait (nothing gives them yet) when the holding changes.
			const waiting = Promise.withResolvers<void>();
			const applied = ConversationSettings.prototype.applied;
			mock.method(ConversationSettings.prototype, "applied", function (this: ConversationSettings, ctx: Context) {
				waiting.resolve();
				return applied.call(this, ctx);
			});
			const submitting = harness.submit(undefined, { text: "first", requestId: "r-given", author: SENDER }, context);
			await waiting.promise;
			mock.restoreAll();
			world.hold(holdingOf({ [Late.name]: [PROVIDER] }));
			await given.promise;
			world.settle({ ...SETTINGS, model: { ...CHOICE, provider: LATE } });
			late.setResponses([fauxAssistantMessage("from late")]);
			await askedReady.promise;
			offered = true;
			refresh!();
			loaded.resolve();
			assert.equal(await settled(harness, await submitting), "done");
			// Asked for the give made during the settings wait, and for the one its refresh made.
			assert.equal(readies, 2);
		} finally {
			mock.restoreAll();
			loaded.resolve();
		}
	});

	it("waits for a model provider given while it waited for the settings, the settings unchanged: its ready", async () => {
		// The parts changed during the settings wait, nothing else did: readiness goes round for the parts alone.
		const Late = testNames.thing("late", { version: 1, ticks: {}, input: obj({}) });
		const late = fauxProvider({ provider: LATE, models: [{ id: "m1" }] });
		const given = Promise.withResolvers<void>();
		const loaded = Promise.withResolvers<void>();
		let offered = false;
		let refresh: (() => void) | undefined;
		const askedReady = Promise.withResolvers<void>();
		let readies = 0;
		world = await harnessWorld(context, {
			holding: holdingOf({}),
			settings: { ...SETTINGS, model: { ...CHOICE, provider: LATE } },
			facets: [
				partFacet("test.late", Late, (things) => {
					if (things.length === 0) return {};
					given.resolve();
					return {
						providers: offered ? [late.provider] : [],
						again: (asked) => {
							refresh = asked;
							return () => {};
						},
						ready: () => {
							askedReady.resolve();
							readies++;
							return loaded.promise;
						},
					};
				}),
			],
		});
		try {
			const harness = await world.harness(context);
			// The submit is held in the settings wait while the holding changes; the settings stay the same object.
			const waiting = Promise.withResolvers<void>();
			const gate = Promise.withResolvers<void>();
			const applied = ConversationSettings.prototype.applied;
			mock.method(
				ConversationSettings.prototype,
				"applied",
				async function (this: ConversationSettings, ctx: Context) {
					waiting.resolve();
					await gate.promise;
					return applied.call(this, ctx);
				},
			);
			const submitting = harness.submit(undefined, { text: "first", requestId: "r-parts", author: SENDER }, context);
			await waiting.promise;
			world.hold(holdingOf({ [Late.name]: [PROVIDER] }));
			await given.promise;
			gate.resolve();
			mock.restoreAll();
			late.setResponses([fauxAssistantMessage("from late")]);
			await askedReady.promise;
			offered = true;
			refresh!();
			loaded.resolve();
			assert.equal(await settled(harness, await submitting), "done");
			// Asked for the give made during the settings wait, and for the one its refresh made.
			assert.equal(readies, 2);
		} finally {
			mock.restoreAll();
			gate.resolve();
			loaded.resolve();
		}
	});

	it("runs on the session's model after a sessions contributor joins a started worker", async () => {
		// Opus's probe I (review round 5), with the model provider's part the reloaded facet must keep.
		world = await harnessWorld(context, { standIn: false });
		const harness = await world.harness(context);
		await eventually(
			() => scheduling(world!),
			(state) => state === "running",
		);
		await world.reload(
			"test.session",
			context,
			defineFacet((_host, self) => {
				thingHarness(self, ModelProviderKind, (things) => ({
					providers: things.some(({ thing }) => thing === FAUX.provider.id) ? [FAUX.provider] : [],
				}));
				self.contribute(SessionSettings, SETTINGS);
				self.contribute(HeldThings, { ...world!.pair!, things: new Map([[ModelProviderKind.name, [PROVIDER]]]) });
			}),
		);
		FAUX.setResponses([fauxAssistantMessage("hello")]);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r-joined", author: SENDER }, context);
		assert.equal(await settled(harness, id), "done");
	});

	it("after a restart, returns a conversation to the run settings when its compaction was cleared meanwhile", async () => {
		// Astra's must 4 (review round 5): the old compaction stayed.
		const compaction = { reserveTokens: 512, keepRecentTokens: 1000 };
		const held = holdingOf({ [ModelProviderKind.name]: [PROVIDER] });
		const first = await harnessWorld(context, {
			holding: held,
			settings: { ...SETTINGS, conversations: new Map([[ROOT_CONVERSATION, { model: CHOICE, compaction }]]) },
		});
		world = first;
		const root = (await (await first.harness(context)).durable.conversation(ROOT_CONVERSATION_ID, context))!;
		await eventually(
			() => root.agent(context),
			(agent) => agent.compaction?.reserveTokens === 512,
		);
		await first.stop(context);
		world = await harnessWorld(context, {
			at: first.path,
			holding: held,
			settings: {
				...SETTINGS,
				conversations: new Map([
					[ROOT_CONVERSATION, { model: { ...CHOICE, model: ids.model("m2") }, compaction: null }],
				]),
			},
		});
		try {
			const harness = await world.harness(context);
			const again = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
			await eventually(
				() => again.agent(context),
				(agent) => agent.model?.modelId === "m2",
			);
			assert.equal((await again.agent(context)).compaction, undefined);
		} finally {
			await world.stop(context);
			await first.close(context);
		}
	});
});

describe("a submit", () => {
	it("asks the parts' readiness again when the settings change while it waits, and waits for that one", async () => {
		const Slow = testNames.thing("slow", { version: 1, ticks: {}, input: obj({}) });
		const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const asked = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		let readies = 0;
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Slow.name]: [PROVIDER] }),
			settings: SETTINGS,
			facets: [
				partFacet("test.slow", Slow, () => ({
					ready: async () => {
						const at = readies++;
						asked[at]?.resolve();
						await gates[at]?.promise;
					},
				})),
			],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("hello")]);
		let submitted = false;
		const submitting = harness
			.submit(undefined, { text: "hi", requestId: "r-settings", author: SENDER }, context)
			.then((id) => {
				submitted = true;
				return id;
			});
		await asked[0]!.promise;
		// New settings while the part's readiness for the old ones runs: its readiness is asked again for them.
		world.settle({ ...SETTINGS, conversations: new Map() });
		gates[0]!.resolve();
		await asked[1]!.promise;
		await turn();
		assert.equal(submitted, false, "the submit waits for the readiness of the settings it runs on");
		gates[1]!.resolve();
		const settled = await (await harness.durable.submission(await submitting, context))!.wait(context);
		assert.equal(settled.status, "done");
	});

	it("reaches the model the session chose, through the model provider the agent holds", async () => {
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
		});
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("hello")]);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r1", author: SENDER }, context);
		const settled = await (await harness.durable.submission(id, context))!.wait(context);
		assert.equal(settled.status, "done");
	});

	it("as its own entry takes none of the kinds the transcript draws itself", async () => {
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
		});
		const harness = await world.harness(context);
		for (const kind of [INPUT_ENTRY, "pi.user", "pi.assistant", "pi.tool-result", "pi.system"]) {
			await refused(
				harness.submit(
					undefined,
					{ text: "x", requestId: `r-${kind}`, author: SENDER, entry: { kind, data: {} } },
					context,
				),
				"invalid",
			);
		}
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
		// Image fitting after the always-installed ones: an image their `afterTool` hooks return is fitted too.
		assert.ok(names.includes("test.dispatcher"));
		assert.ok(names.indexOf("test.dispatcher") < names.indexOf("fit-images"));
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
		world = await harnessWorld(context, { standIn: false, facets: [{ name: "test.plugin", facet: plugin }] });
		const harness = await world.harness(context);
		given!.set([defineExtension({ name: "test.first" }), defineExtension({ name: "test.later" })]);
		await eventually(
			() => extensions(harness),
			(installed) => installed.some(({ name }) => name === "test.later"),
		);
		// Installed after the senders and the things plugin's own (no code mode: no code mode thing is held), before one-shot replies and image
		// fitting; one added later appends, those last two moving back behind it.
		assert.deepEqual(
			(await extensions(harness)).map(({ name }) => name),
			["pi.harness.inputs", "pi.harness.things", "test.first", "test.later", "pi.harness.replies", "fit-images"],
		);
		given!.set([]);
		await eventually(
			() => extensions(harness),
			(installed) => !installed.some(({ name }) => name.startsWith("test.")),
		);
	});
});

/** A task named `name` that sleeps `ms`, then ends: stored, it can run only where its extension is installed. */
function sleeping(name: string, ms: number) {
	return defineTask<null, { phase: "sleep" } | { phase: "end" }, null>({
		name,
		version: 1,
		initial: () => ({ phase: "sleep" }),
		phases: {
			sleep: (_task, runtime, ctx) => runtime.sleepUntil(runtime.now() + ms, { phase: "end" }, ctx),
			end: (_task, runtime, ctx) =>
				runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), ctx),
		},
		abort: (_task, runtime, ctx) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
	});
}

/** Tasks sleeping an hour, half an hour, and 300 ms. */
const Sleeper = sleeping("test.sleeper", 3_600_000);
const Dozer = sleeping("test.dozer", 1_800_000);
const Napper = sleeping("test.napper", 300);

describe("busy", () => {
	it("counts busy while a sleep is armed, idle once none is", async () => {
		const plugin = defineFacet((_host, self) =>
			self.contribute(HarnessPlugins, [defineExtension({ name: "test.sleeps", tasks: [Sleeper, Dozer] })]),
		);
		world = await harnessWorld(context, {
			standIn: false,
			facets: [{ name: "test.plugin", facet: plugin }],
		});
		const harness = await world.harness(context);
		const busy = await world.host.registry(WorkerBusy, context);
		const late = await harness.durable.commit(
			(tx) =>
				tx.createTask(Sleeper, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		const first = await until(harness.deadline, ({ wakeAt }) => wakeAt !== undefined, context);
		await eventually(
			() => busy.value,
			(value) => value === 1,
		);
		// An earlier sleep is a new deadline, still busy.
		const early = await harness.durable.commit(
			(tx) =>
				tx.createTask(Dozer, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		await until(harness.deadline, (value) => value !== first && value.wakeAt !== undefined, context);
		assert.equal(busy.value, 1);
		await harness.durable.abortTask(early, context);
		await harness.durable.abortTask(late, context);
		await until(harness.deadline, ({ wakeAt }) => wakeAt === undefined, context);
		await eventually(
			() => busy.value,
			(value) => value === 0,
		);
	});
});

describe("interface-wide parts", () => {
	it("are called with the things the holding lists at their slot, installed under it, called again with none once the holding drops them", async () => {
		const Gadget = testNames.interface("gadget", { version: 1, ticks: {} });
		const seen: (readonly string[])[] = [];
		const gadgets = defineFacet((_host, self) =>
			thingHarness(self, Gadget, (things) => {
				seen.push(things.map(({ thing }) => thing));
				return { description: "Gadgets." };
			}),
		);
		const slot = interfaceSlot(Gadget.name, "test.gadgets");
		const gadget = { thing: "g1" } as unknown as HeldThing;
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [slot]: [gadget] }),
			settings: SETTINGS,
			facets: [{ name: "test.gadgets", facet: gadgets }],
		});
		const harness = await world.harness(context);
		await eventually(
			async () => (await extensions(harness)).map(({ name }) => name),
			(names) => names.includes(slot),
		);
		assert.deepEqual(seen.at(-1), ["g1"]);
		world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER] }));
		await eventually(
			() => seen.at(-1),
			(things) => things?.length === 0,
		);
	});
});

describe("the session's work ended", () => {
	// Restored, a new worker resumes the run mid-tool and the queued input.
	it("freezes the work: Durable closed, the worker stopped, sends refused; a new worker resumes", async () => {
		const first = await toolsWorld();
		world = first;
		const harness = await first.harness(context);
		const id = await submitRun(harness, "r-frozen");
		await entered.promise;
		// Queued behind the run (a follow-up): kept across the archive.
		const queued = await harness.submit(
			undefined,
			{ text: "and then", requestId: "r-queued", author: SENDER },
			context,
		);
		first.settle({ ...SETTINGS, ended: true });
		await eventually(
			() => first.closes(),
			(count) => count === 1,
		);
		await assert.rejects(
			harness.submit(undefined, { text: "again", requestId: "r-again", author: SENDER }, context),
			(error) => isChordError(error, "forbidden") && /work ended/.test(error.message),
		);
		// Closed: Durable takes no further work.
		await assert.rejects(harness.durable.inspect(context));
		await first.stop(context);
		// Restored: the next worker opens the store and resumes where the work was (the interrupted call answered as
		// interrupted, the run to its answer, then the queued input).
		FAUX.setResponses([fauxAssistantMessage([fauxText("done")]), fauxAssistantMessage([fauxText("then")])]);
		world = await toolsWorld({ at: first.path });
		try {
			const resumed = await world.harness(context);
			assert.equal(await settled(resumed, id), "done");
			assert.equal(await settled(resumed, queued), "done");
			assert.deepEqual((await transcript(resumed)).answers.slice(-2), ["done", "then"]);
		} finally {
			await world.stop(context);
			await first.close(context);
		}
	});

	it("runs nothing after the end on a harness not resumed yet: a background task waits for the restore", async () => {
		const plugin = {
			name: "test.napping",
			facet: defineFacet((_host, self) =>
				self.contribute(HarnessPlugins, [defineExtension({ name: "test.napping", tasks: [Napper] })]),
			),
		};
		// No holding yet: the harness waits for it, so nothing resumed.
		const first = await harnessWorld(context, { settings: SETTINGS, facets: [plugin] });
		world = first;
		const harness = await first.harness(context);
		const task = await harness.durable.commit(
			(tx) =>
				tx.createTask(Napper, null, {
					ownership: { kind: "conversation" },
					conversationId: ROOT_CONVERSATION_ID,
					background: true,
				}),
			context,
		);
		assert.equal((await harness.durable.inspect(context)).scheduling, "paused");
		first.settle({ ...SETTINGS, ended: true });
		await eventually(
			() => first.closes(),
			(count) => count === 1,
		);
		await first.stop(context);
		// The next worker, before it resumes: the task never ran (it would be asleep or done).
		world = await harnessWorld(context, { settings: SETTINGS, facets: [plugin], at: first.path });
		try {
			const next = await world.harness(context);
			const inspected = await next.durable.inspect(context);
			assert.deepEqual(
				[inspected.scheduling, inspected.tasks.find(({ record }) => record.id === task)?.state.kind],
				["paused", "pending"],
			);
			world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER] }));
			await eventually(
				() => next.durable.getTask(task, context),
				(record) => record?.state.status === "terminal",
			);
		} finally {
			await world.stop(context);
			await first.close(context);
		}
	});

	it("resumes nothing when the work ended while the harness waited for readiness", async (t) => {
		// No holding: the harness and a send wait for it.
		world = await harnessWorld(context, { settings: SETTINGS });
		const harness = await world.harness(context);
		const resume = t.mock.method(harness.durable, "resume");
		// The end's close held, so a resume made at readiness's end would still reach an open Durable.
		const closing = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const close = harness.durable.close.bind(harness.durable);
		t.mock.method(harness.durable, "close", async (...args: Parameters<typeof close>) => {
			closing.resolve();
			await release.promise;
			return close(...args);
		});
		try {
			const pending = harness.submit(
				undefined,
				{ text: "while waiting", requestId: "r-waiting", author: SENDER },
				context,
			);
			world.settle({ ...SETTINGS, ended: true });
			await closing.promise;
			// The send's wait ended with the harness's own (both end at the end): the harness's went on before it.
			await assert.rejects(pending, (error) => isChordError(error, "forbidden") && /work ended/.test(error.message));
			assert.equal(resume.mock.callCount(), 0);
		} finally {
			release.resolve();
		}
	});

	it("ends a send's wait for readiness at the end: refused at once, not after the ready bound", async (t) => {
		world = await harnessWorld(context, { settings: SETTINGS });
		const harness = await world.harness(context);
		// Freeze only the send's wait for the missing holding. It must end without the ready timer firing.
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const pending = harness.submit(
			undefined,
			{ text: "while waiting", requestId: "r-waiting", author: SENDER },
			context,
		);
		world.settle({ ...SETTINGS, ended: true });
		await assert.rejects(pending, (error) => isChordError(error, "forbidden") && /work ended/.test(error.message));
		t.mock.timers.reset();
	});

	// Astra, ERNDL-1250 close delta: a restore while the close waited for a tool's cleanup made the settings follower
	// commit to the closed Durable.
	for (const replay of ["safe", "unsafe"] as const) {
		it(`stays ended for this Durable's life: a restore during the close writes nothing (${replay} tool)`, async () => {
			let calls = 0;
			const entered = Promise.withResolvers<void>();
			const cancelled = Promise.withResolvers<void>();
			const cleanup = Promise.withResolvers<void>();
			const Echo = testNames.thing("echo", { version: 1, ticks: {}, input: obj({}) });
			const echo = defineTool({
				name: "echo_call",
				description: "Records a call.",
				direct: true,
				replay,
				parameters: obj({}),
				execute: async (_args, _api, ctx) => {
					const call = ++calls;
					if (call === 1) {
						entered.resolve();
						await untilAborted(ctx);
						cancelled.resolve();
						await cleanup.promise;
					}
					return { output: [{ type: "text", text: `call ${call}` }] };
				},
			});
			const worldAt = (at?: string) =>
				harnessWorld(context, {
					settings: SETTINGS,
					holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Echo.name]: [] }),
					facets: [partFacet("test.echo", Echo, () => ({ tools: [echo] }))],
					...(at === undefined ? {} : { at }),
				});
			const first = await worldAt();
			world = first;
			try {
				const harness = await first.harness(context);
				FAUX.setResponses([fauxAssistantMessage([fauxToolCall("echo_call", {})], { stopReason: "toolUse" })]);
				const running = await harness.submit(
					undefined,
					{ text: "call", requestId: "r-call", author: SENDER },
					context,
				);
				await entered.promise;
				const queued = await harness.submit(
					undefined,
					{ text: "after it", requestId: "r-after", author: SENDER },
					context,
				);
				first.settle({ ...SETTINGS, ended: true });
				await cancelled.promise;
				// Restored while the close waits for the tool: new settings, which this harness must not write.
				first.settle({ ...SETTINGS, model: { ...CHOICE, thinking: "high" } });
				await assert.rejects(
					harness.submit(undefined, { text: "late", requestId: "r-late", author: SENDER }, context),
					(error) => isChordError(error, "forbidden") && /work ended/.test(error.message),
				);
				cleanup.resolve();
				await eventually(
					() => first.closes(),
					(count) => count === 1,
				);
				assert.deepEqual(
					first.errors.filter((error) => error.kind === "routine_failed"),
					[],
				);
				await first.stop(context);
				FAUX.setResponses([fauxAssistantMessage("resumed"), fauxAssistantMessage("after")]);
				world = await worldAt(first.path);
				const resumed = await world.harness(context);
				assert.equal(await settled(resumed, running), "done");
				assert.equal(await settled(resumed, queued), "done");
				assert.equal(calls, replay === "safe" ? 2 : 1);
			} finally {
				cleanup.resolve();
				await world.stop(context);
				if (world !== first) await first.close(context);
			}
		});
	}

	// Astra, ERNDL-1250 worker-end recheck: the end step and the harness's own close each stopped a part's `again`.
	it("ends a running part effect at the end and stops each part's again subscription once", async () => {
		const Effects = testNames.thing("effects", { version: 1, ticks: {}, input: obj({}) });
		const started = Promise.withResolvers<void>();
		const cancelled = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		let runs = 0;
		let stops = 0;
		world = await harnessWorld(context, {
			settings: SETTINGS,
			holding: holdingOf({ [Effects.name]: [] }),
			facets: [
				partFacet("test.effects", Effects, () => ({
					again: () => () => void stops++,
					effect: async (_effects, ctx) => {
						runs++;
						started.resolve();
						await untilAborted(ctx);
						cancelled.resolve();
						await finish.promise;
					},
				})),
			],
		});
		try {
			await world.harness(context);
			await started.promise;
			world.settle({ ...SETTINGS, ended: true });
			await cancelled.promise;
			// Restored and given again while it ends: nothing starts.
			world.settle(SETTINGS);
			world.hold(holdingOf({ [Effects.name]: [] }));
			finish.resolve();
			await eventually(
				() => world!.closes(),
				(count) => count === 1,
			);
			await world.stop(context);
			assert.deepEqual([runs, stops], [1, 1]);
		} finally {
			finish.resolve();
		}
	});

	// Astra, ERNDL-1250 worker-end recheck: a worker whose session had ended before it started still started a part's
	// effect (a part's migration) on that harness.
	it("starts no part effect when the work has ended before the harness opened", async () => {
		const Effects = testNames.thing("effects", { version: 1, ticks: {}, input: obj({}) });
		let calls = 0;
		world = await harnessWorld(context, {
			settings: { ...SETTINGS, ended: true },
			holding: holdingOf({ [Effects.name]: [] }),
			facets: [partFacet("test.effects", Effects, () => ({ effect: async () => void calls++ }))],
		});
		await eventually(
			() => world!.closes(),
			(count) => count === 1,
		);
		assert.equal(calls, 0);
	});

	it("closes Durable and stops the worker when the work has ended before the harness opened", async () => {
		world = await harnessWorld(context, { settings: { ...SETTINGS, ended: true }, holding: holdingOf({}) });
		await world.harness(context);
		await eventually(
			() => world!.closes(),
			(count) => count === 1,
		);
	});

	// Astra, ERNDL-1250 close delta: a send whose lookup returned after the end and a restore fell through to Durable's
	// plain "Session is closed".
	it("refuses, typed, a send whose conversation lookup returns after the end and a restore", async (t) => {
		world = await harnessWorld(context, { settings: SETTINGS, holding: holdingOf({}) });
		const harness = await world.harness(context);
		const looked = Promise.withResolvers<void>();
		const unblock = Promise.withResolvers<void>();
		const lookup = harness.durable.conversation.bind(harness.durable);
		t.mock.method(harness.durable, "conversation", async (...args: Parameters<typeof lookup>) => {
			const target = await lookup(...args);
			looked.resolve();
			await unblock.promise;
			return target;
		});
		try {
			const pending = harness.submit(
				undefined,
				{ text: "across the end", requestId: "r-across", author: SENDER },
				context,
			);
			await looked.promise;
			world.settle({ ...SETTINGS, ended: true });
			await eventually(
				() => world!.closes(),
				(count) => count === 1,
			);
			world.settle(SETTINGS);
			unblock.resolve();
			await assert.rejects(pending, (error) => isChordError(error, "forbidden") && /work ended/.test(error.message));
		} finally {
			unblock.resolve();
		}
	});

	// Astra, ERNDL-1250 non-core round: a send whose conversation lookup returned after the end was submitted and ran.
	it("refuses a send whose conversation lookup returns after the work ended", async (t) => {
		world = await harnessWorld(context, { holding: holdingOf({}), settings: SETTINGS });
		const harness = await world.harness(context);
		const looked = Promise.withResolvers<void>();
		const unblock = Promise.withResolvers<void>();
		const lookup = harness.durable.conversation.bind(harness.durable);
		t.mock.method(harness.durable, "conversation", async (...args: Parameters<typeof lookup>) => {
			const target = await lookup(...args);
			looked.resolve();
			await unblock.promise;
			return target;
		});
		const pending = harness.submit(
			undefined,
			{ text: "across the end", requestId: "r-across", author: SENDER },
			context,
		);
		await looked.promise;
		world.settle({ ...SETTINGS, ended: true });
		await until(
			await world.host.registry(SessionSettings, context),
			(value) => value?.ended === true,
			within("the end", context),
		);
		unblock.resolve();
		await assert.rejects(pending, (error) => isChordError(error, "forbidden") && /work ended/.test(error.message));
	});
});

/** A mention with its expansion: one text block between its tags, or `content` instead. */
function expansionOf(
	label: string,
	content: ExpandedMention["content"] = [{ type: "text", text: `about ${label}` }],
): ExpandedMention {
	return {
		mention: {
			type: "test.note" as MentionTypeName,
			subject: {},
			label,
			at: 0,
			end: label.length + 1,
			outcome: "expanded",
		},
		content,
	};
}

/** The blocks of the main conversation's last input, as the model reads them. */
async function lastInput(harness: OpenHarness): Promise<readonly { type: string; text?: string; data?: string }[]> {
	const root = await harness.durable.root(context);
	const inputs = (await root.entries({ order: "ascending" }, 100, undefined, context)).items.filter(
		({ kind }) => kind === INPUT_ENTRY,
	);
	return inputs.at(-1)!.model![0]!.content as readonly { type: string; text?: string; data?: string }[];
}

// Astra, ERNDL-1496 review round 1 (must 6): a send waited for readiness, then for the mentions' own 10 s, then for
// readiness again; and an expansion could read the session before any holding.
describe("a send's mentions", () => {
	it("are expanded once, after the one readiness, with the ready bound as the send's one deadline", async (t) => {
		world = await harnessWorld(context, { settings: SETTINGS });
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("ok")]);
		const calls: { at: number; deadline: number; session: boolean }[] = [];
		// Advance just the wall clock between the submit and the give. Its deadline must start at the submit.
		const started = Date.now();
		t.mock.timers.enable({ apis: ["Date"], now: started });
		const submitting = harness.submit(
			undefined,
			{
				text: "@Plan",
				requestId: "r-mentions",
				author: SENDER,
				mentions: async (deadline) => {
					calls.push({ at: Date.now(), deadline, session: harness.objects !== undefined });
					return { text: "@Plan", mentions: [expansionOf("Plan")] };
				},
			},
			context,
		);
		t.mock.timers.tick(200);
		await turn();
		assert.equal(calls.length, 0, "not before the holding came");
		world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER] }));
		await submitting;
		t.mock.timers.reset();
		assert.equal(calls.length, 1);
		assert.ok(calls[0]!.session, "the session is there once a holding was applied");
		assert.equal(calls[0]!.deadline, started + READY_MS, "the deadline is the ready bound from the call");
		assert.deepEqual(
			(await lastInput(harness)).slice(1).map(({ text }) => text),
			["@Plan", "about Plan"],
		);
	});

	it("with no holding in time: expanded at the deadline, with no session to read", async (t) => {
		const reported = mock.method(console, "error", () => {});
		try {
			world = await harnessWorld(context, { settings: SETTINGS });
			const harness = await world.harness(context);
			// The worker is open, no work running. Only the submit arms a timer here: the ready bound
			// (timed below in "bounds the whole wait"). Restore the clock before the worker closes.
			t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
			const seen: { late: boolean; session: boolean }[] = [];
			const submitting = harness.submit(
				undefined,
				{
					text: "@Plan",
					requestId: "r-absent",
					author: SENDER,
					mentions: async (deadline) => {
						seen.push({ late: deadline <= Date.now(), session: harness.objects !== undefined });
						return { text: "@Plan", mentions: [expansionOf("Plan", [{ type: "text", text: "nothing" }])] };
					},
				},
				context,
			);
			t.mock.timers.tick(READY_MS);
			await submitting;
			t.mock.timers.reset();
			assert.deepEqual(seen, [{ late: true, session: false }]);
			assert.ok(reported.mock.callCount() > 0, "the missing holding is reported");
		} finally {
			mock.restoreAll();
		}
	});

	it("a cancelled send places nothing: the expansion's context ends with it", async () => {
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
		});
		const harness = await world.harness(context);
		const gone = new Error("the person went");
		const { context: cancelled, cancel } = withCancel(context);
		let ended = false;
		const submitting = harness.submit(
			undefined,
			{
				text: "@Plan",
				requestId: "r-cancelled",
				author: SENDER,
				mentions: (_deadline, ctx) =>
					new Promise((_resolve, reject) => {
						ctx.abortSignal?.addEventListener("abort", () => {
							ended = true;
							reject(ctx.abortSignal?.reason);
						});
						cancel(gone);
					}),
			},
			cancelled,
		);
		await assert.rejects(submitting, (error) => error === gone);
		assert.ok(ended);
		const root = await harness.durable.root(context);
		const inputs = (await root.entries({ order: "ascending" }, 100, undefined, context)).items.filter(
			({ kind }) => kind === INPUT_ENTRY,
		);
		assert.deepEqual(inputs, []);
	});

	it("may answer another text than was typed, and the model gets that text", async () => {
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
		});
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("ok")]);
		await harness.submit(
			undefined,
			{
				text: "/review @Plan",
				requestId: "r-rewritten",
				author: SENDER,
				mentions: async () => {
					const plan = expansionOf("Plan");
					return {
						text: "Review the diff. then @Plan",
						mentions: [{ ...plan, mention: { ...plan.mention, at: 22, end: 27 } }],
					};
				},
			},
			context,
		);
		assert.deepEqual(
			(await lastInput(harness)).slice(1).map(({ text }) => text),
			["Review the diff. then @Plan", "about Plan"],
		);
	});
});

/** A tool that returns a 3000x2000 PNG (and a damaged one). */
const Screens = testNames.thing("screens", { version: 1, ticks: {}, input: obj({}) });
const shot = defineTool({
	name: "screens_shot",
	direct: true,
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
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Screens.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.screens", Screens, () => ({ tools: [shot] }))],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([
			fauxAssistantMessage([fauxToolCall("screens_shot", {})], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		const id = await harness.submit(undefined, { text: "shoot", requestId: "r2", author: SENDER }, context);
		assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		const { messages } = await root.context(context);
		const result = messages.find((message) => message.role === "toolResult");
		assert.ok(result !== undefined && result.role === "toolResult");
		const images = result.content.filter((part) => part.type === "image");
		assert.equal(images.length, 1);
		const [width, height] = pngSize(Buffer.from(images[0]!.data, "base64"));
		assert.ok(width <= 2000 && height <= 2000, `${width}x${height}`);
		// What changed is said in the info diagnostic (code `image`), the damaged image's note included.
		const notes = result.content.filter((part) => part.type === "text").map(({ text }) => text);
		assert.ok(
			notes.some((text) => /\[info\].*cannot be prepared/s.test(text)),
			notes.join("\n"),
		);
	});

	// Astra and Opus, ERNDL-1496 review round 1 (must 5): a mention's images were stored as its type gave them.
	it("fits a mention's images to the conversation's model before they are stored; a damaged one is left out with a note", async () => {
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
		});
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("ok")]);
		const big = png(3000, 2000).toString("base64");
		await harness.submit(
			undefined,
			{
				text: "@Shot",
				requestId: "r-image",
				author: SENDER,
				mentions: async () => ({
					text: "@Shot",
					mentions: [
						expansionOf("Shot", [
							{ type: "image", data: big, mimeType: "image/png" },
							{ type: "image", data: Buffer.from("not a png").toString("base64"), mimeType: "image/png" },
						]),
					],
				}),
			},
			context,
		);
		const blocks = (await lastInput(harness)).slice(2);
		const images = blocks.filter(({ type }) => type === "image");
		assert.equal(images.length, 1, "the damaged image left out");
		const [width, height] = pngSize(Buffer.from(images[0]!.data!, "base64"));
		assert.ok(width <= 2000 && height <= 2000, `${width}x${height}`);
		assert.ok(
			blocks.some(({ text }) => text?.includes("cannot be prepared")),
			JSON.stringify(blocks.map(({ text }) => text)),
		);
	});

	it("leaves a nested call's image to its program, fits a subagent's and an always-installed hook's", async () => {
		const nested = defineTool({
			name: "screens_nested",
			direct: true,
			description: "Takes a screenshot through another tool.",
			parameters: obj({}),
			execute: async (_args, api, ctx) => {
				const run = await api.executeTool("screens_shot", {}, ctx);
				const [first] = run.structuredOutput as { type: string; data: string }[];
				return { output: [{ type: "text", text: pngSize(Buffer.from(first!.data, "base64")).join("x") }] };
			},
		});
		const plain = defineTool({
			name: "screens_plain",
			direct: true,
			description: "Answers text.",
			parameters: obj({}),
			execute: async () => ({ output: [{ type: "text", text: "plain" }] }),
		});
		const hooked = defineFacet((_host, self) =>
			self.contribute(HarnessPlugins, [
				defineExtension({
					name: "test.hooked",
					tasks: [Sleeper],
					hooks: [
						hook(ToolTask, {
							afterTool: (call, result) =>
								call.name === "screens_plain"
									? {
											...result,
											output: [
												{ type: "image", data: png(3000, 2000).toString("base64"), mimeType: "image/png" },
											],
										}
									: undefined,
						}),
					],
				}),
			]),
		);
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Screens.name]: [] }),
			settings: SETTINGS,
			facets: [
				partFacet("test.screens", Screens, () => ({ tools: [shot, nested, plain] })),
				{ name: "test.hooked", facet: hooked },
			],
		});
		const harness = await world.harness(context);
		await eventually(
			() => scheduling(world!),
			(state) => state === "running",
		);
		const calling = (tool: string) => [
			fauxAssistantMessage([fauxToolCall(tool, {})], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		];
		FAUX.setResponses([...calling("screens_nested"), ...calling("screens_plain")]);
		assert.equal(
			await settled(
				harness,
				await harness.submit(undefined, { text: "n", requestId: "r-n", author: SENDER }, context),
			),
			"done",
		);
		assert.equal(
			await settled(
				harness,
				await harness.submit(undefined, { text: "p", requestId: "r-p", author: SENDER }, context),
			),
			"done",
		);
		const { results } = await transcript(harness);
		assert.equal(results[0], "3000x2000");
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		assert.ok(await fittedImage(root, "screens_plain"));
		const child = await harness.durable.commit(async (tx) => {
			const owner = await tx.createTask(Sleeper, null, {
				ownership: { kind: "conversation" },
				conversationId: ROOT_CONVERSATION_ID,
			});
			return (await tx.createConversation({ ownership: { kind: "task", taskId: owner } })).id;
		}, context);
		const subagent = (await harness.durable.conversation(child, context))!;
		FAUX.setResponses(calling("screens_shot"));
		const id = (await subagent.submit({ type: "input", content: "shoot", requestId: "r-sub" }, context)).id;
		assert.equal(await settled(harness, id), "done");
		assert.ok(await fittedImage(subagent, "screens_shot"));
	});
});

/** Whether `conversation`'s result of tool `name` carries one image, fitted within 2000x2000. */
async function fittedImage(conversation: Conversation, name: string): Promise<boolean> {
	const { messages } = await conversation.context(context);
	const result = messages.find((message) => message.role === "toolResult" && message.toolName === name);
	if (result?.role !== "toolResult") return false;
	const images = result.content.filter((part) => part.type === "image");
	const [width, height] = images.length === 1 ? pngSize(Buffer.from(images[0]!.data, "base64")) : [0, 0];
	return width > 0 && width <= 2000 && height <= 2000;
}

/** A kind whose part gives `guard_run` always and, while one of its things is held, a gate that blocks it. */
const Guard = testNames.thing("guard", { version: 1, ticks: {}, input: obj({}) });
const guardRun = defineTool({
	name: "guard_run",
	direct: true,
	description: "Runs.",
	parameters: obj({}),
	execute: async () => ({ output: [{ type: "text", text: "ran" }] }),
});
/** Built once, as a part builds its hooks once per session: a give with the same objects installs nothing. */
const GUARD_HOOKS = [
	hook(ToolTask, { beforeTool: (call) => (call.name === "guard_run" ? { block: "guarded here" } : undefined) }),
];

/** Target §12's gate, given by a deploy kind's part: a risky `bash` call waits for a person's answer. */
const Deploy = testNames.thing("deploy", { version: 1, ticks: {}, input: obj({}) });
const Approval = defineSignal({ name: "approvals.decision", version: 1, schema: obj({ allow: bool() }) });
const DAY = 24 * 60 * 60 * 1000;
const isRisky = (args: Record<string, unknown>) => String(args.command).startsWith("rm ");
const digest = (args: unknown) => Buffer.from(JSON.stringify(args)).toString("base64url");
const APPROVALS = [
	hook(ToolTask, {
		beforeTool: async (call, api, ctx) => {
			if (call.name !== "bash" || !isRisky(call.arguments)) return undefined; // every other call passes
			const key = digest(call.arguments); // other arguments, another question
			const state = await api.readSignal(Approval, key, ctx);
			// One deadline per question, memoized: every later pass reuses it.
			const until = await api.memo(`approvals.until.${key}`, api.now() + DAY, ctx);
			if (state === undefined) return { sleep: { signals: [Approval.key(key)], until } }; // parked
			if (state.kind === "expired") return { block: "No approval within a day" };
			return state.value.allow ? undefined : { block: "Not approved" };
		},
	}),
];
const deployBash = defineTool({
	name: "bash",
	direct: true,
	description: "Runs a command.",
	parameters: obj({ command: str() }),
	execute: async ({ command }) => ({ output: [{ type: "text", text: `ran: ${command}` }] }),
});
const deployFacet = partFacet("test.deploy", Deploy, () => ({ tools: [deployBash], hooks: APPROVALS }));

/** A held thing `thing` (the hook cases' parts read only whether they hold any). */
const held = (thing: string): HeldThing => ({ thing }) as unknown as HeldThing;

/** A world holding the model provider and `Kind`'s `things`, with `facets`. */
const hookWorld = (
	Kind: { readonly name: string },
	things: readonly HeldThing[],
	facets: readonly PluginFacet<PiRoamPrincipal>[],
) =>
	harnessWorld(context, {
		holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Kind.name]: things }),
		settings: SETTINGS,
		facets,
	});

/** A plugin whose `HarnessPlugins` contribution the test sets after open (`set`). */
function latePlugin() {
	let given: Writable<readonly Extension[]> | undefined;
	const facet = defineFacet((host) =>
		contribute(host, "test.late", (object) => {
			given = object.writable<readonly Extension[]>([]);
			object.contribute(HarnessPlugins, given);
		}),
	);
	return { plugin: { name: "test.late", facet }, set: (extensions: readonly Extension[]) => given!.set(extensions) };
}

/** Submits a turn whose model calls `tool` with `args`, then answers. */
async function submitCall(
	harness: OpenHarness,
	tool: string,
	args: Parameters<typeof fauxToolCall>[1],
	requestId: string,
) {
	FAUX.setResponses([
		fauxAssistantMessage([fauxToolCall(tool, args)], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("answered")]),
	]);
	return await harness.submit(undefined, { text: "go", requestId, author: SENDER }, context);
}

/** The root conversation's tool slot once it sleeps (parked at its gates). */
async function parked(harness: OpenHarness) {
	const slot = await eventually(
		async () => (await harness.durable.snapshot(LiveDoc, ROOT_CONVERSATION_ID, context))?.tools?.at(-1),
		(found) => found?.status === "sleeping",
	);
	return slot!.taskId!;
}

/** The text of the root conversation's last tool result. */
async function lastResult(harness: OpenHarness) {
	return (await transcript(harness)).results.at(-1);
}

describe("a kind's hooks", () => {
	it("block a call while a thing is held (the model's tool result says so); let go, the call runs", async () => {
		world = await hookWorld(
			Guard,
			[held("g1")],
			[partFacet("test.guard", Guard, () => ({ tools: [guardRun], hooks: GUARD_HOOKS }))],
		);
		const harness = await world.harness(context);
		assert.equal(await settled(harness, await submitCall(harness, "guard_run", {}, "r-held")), "done");
		assert.match((await lastResult(harness)) ?? "", /guarded here/);
		world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Guard.name]: [] }));
		assert.equal(await settled(harness, await submitCall(harness, "guard_run", {}, "r-let-go")), "done");
		assert.equal(await lastResult(harness), "ran");
	});

	it("give target §12's gate as a part: a parked call runs once approved, is blocked once denied", async () => {
		world = await hookWorld(Deploy, [held("d1")], [deployFacet]);
		const harness = await world.harness(context);
		for (const allow of [true, false]) {
			const command = allow ? "rm -rf build" : "rm -rf dist";
			const id = await submitCall(harness, "bash", { command }, `r-${allow}`);
			const task = await parked(harness);
			const key = digest({ command });
			assert.equal(await harness.durable.signal(task, Approval, key, { allow }, context), "delivered");
			assert.equal(await settled(harness, id), "done");
			if (allow) assert.equal(await lastResult(harness), `ran: ${command}`);
			else assert.match((await lastResult(harness)) ?? "", /Not approved/);
		}
	});

	it("check a parked call again at the let go: without the gate, its tool still offered, it runs", async () => {
		world = await hookWorld(Deploy, [held("d1")], [deployFacet]);
		const harness = await world.harness(context);
		const id = await submitCall(harness, "bash", { command: "rm -rf build" }, "r-parked");
		await parked(harness);
		world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Deploy.name]: [] }));
		assert.equal(await settled(harness, id), "done");
		assert.equal(await lastResult(harness), "ran: rm -rf build");
	});

	it("fit an image a kind's afterTool returns, as every other tool result's", async () => {
		const Shots = testNames.thing("shots", { version: 1, ticks: {}, input: obj({}) });
		const plain = defineTool({
			name: "shots_plain",
			direct: true,
			description: "Answers text.",
			parameters: obj({}),
			execute: async () => ({ output: [{ type: "text", text: "plain" }] }),
		});
		const image = [{ type: "image" as const, data: png(3000, 2000).toString("base64"), mimeType: "image/png" }];
		const hooks = [hook(ToolTask, { afterTool: (_call, result) => ({ ...result, output: image }) })];
		world = await hookWorld(Shots, [held("s1")], [partFacet("test.shots", Shots, () => ({ tools: [plain], hooks }))]);
		const harness = await world.harness(context);
		const names = (await extensions(harness)).map(({ name }) => name);
		assert.deepEqual(
			[names.includes("test.shots"), names.at(-1)],
			[true, "fit-images"],
			"image fitting after the kind (and after every kind's)",
		);
		assert.equal(await settled(harness, await submitCall(harness, "shots_plain", {}, "r-shot")), "done");
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		assert.ok(await fittedImage(root, "shots_plain"), "the hook's image fitted");
	});

	// Astra's repro (round 1): the recipe's part gives its tool and its gate only while held.
	it("end a parked call tool_unavailable when the let go takes its tool with the gate", async () => {
		const hooks = [hook(ToolTask, { beforeTool: () => ({ sleep: { signals: [Approval.key("count")] } }) })];
		world = await hookWorld(
			Guard,
			[held("tally")],
			[partFacet("test.guard", Guard, (things) => (things.length > 0 ? { tools: [guardRun], hooks } : {}))],
		);
		const harness = await world.harness(context);
		const id = await submitCall(harness, "guard_run", {}, "r-withdraw");
		await parked(harness);
		world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Guard.name]: [] }));
		assert.equal(await settled(harness, id), "done");
		assert.match((await lastResult(harness)) ?? "", /Tool guard_run is not available/);
	});

	// Astra's repro (round 1): hooks run in install order, and an extension contributed after open is appended.
	it("dispatch a late always-installed hook after an already-held kind's: install order", async () => {
		const order: string[] = [];
		const observe = (who: string) =>
			hook(ToolTask, {
				beforeTool: () => {
					order.push(who);
					return undefined;
				},
			});
		const late = latePlugin();
		world = await hookWorld(
			Guard,
			[held("g")],
			[partFacet("test.guard", Guard, () => ({ tools: [guardRun], hooks: [observe("kind")] })), late.plugin],
		);
		const harness = await world.harness(context);
		late.set([defineExtension({ name: "test.late-hook", hooks: [observe("plugin")] })]);
		await eventually(
			() => extensions(harness),
			(installed) => installed.some(({ name }) => name === "test.late-hook"),
		);
		assert.equal(await settled(harness, await submitCall(harness, "guard_run", {}, "r-late")), "done");
		assert.deepEqual(order, ["kind", "plugin"], "the kind's hook first, the late plugin's after it");
	});

	// Astra's probe (round 1): an append (with image fitting's two publications) wakes a parked gate once.
	it("wake a parked gate once for an append, then decide it by the kind's replacement hook", async () => {
		let calls = 0;
		const late = latePlugin();
		const gate = [
			hook(ToolTask, {
				beforeTool: () => {
					calls++;
					return { sleep: { signals: [Approval.key("color")] } };
				},
			}),
		];
		const changed = [hook(ToolTask, { beforeTool: () => ({ block: "changed my mind" }) })];
		world = await hookWorld(
			Guard,
			[held("first")],
			[
				partFacet("test.guard", Guard, (things) => ({
					tools: [guardRun],
					hooks: things[0]?.thing === "first" ? gate : changed,
				})),
				late.plugin,
			],
		);
		const harness = await world.harness(context);
		const id = await submitCall(harness, "guard_run", {}, "r-append");
		await parked(harness);
		assert.equal(calls, 1);
		late.set([defineExtension({ name: "test.append" })]);
		await eventually(
			async () => calls,
			(count) => count >= 2,
		);
		await parked(harness);
		world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Guard.name]: [held("second")] }));
		assert.equal(await settled(harness, id), "done");
		assert.match((await lastResult(harness)) ?? "", /changed my mind/);
		assert.equal(calls, 2, "one gate pass for the append");
	});

	// Astra's probe (round 1): a phase resolves its hooks once, from its own snapshot.
	it("keep a running phase's hooks when the thing is let go before it answers; the next call has none", async () => {
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const hooks = [
			hook(ToolTask, {
				beforeTool: async () => {
					entered.resolve();
					await release.promise;
					return { block: "old phase" };
				},
			}),
		];
		world = await hookWorld(
			Guard,
			[held("g")],
			[partFacet("test.guard", Guard, () => ({ tools: [guardRun], hooks }))],
		);
		const harness = await world.harness(context);
		const id = await submitCall(harness, "guard_run", {}, "r-phase");
		try {
			await entered.promise;
			world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Guard.name]: [] }));
			await eventually(
				() => extensions(harness),
				(installed) => installed.find(({ name }) => name === Guard.name)?.hooks === undefined,
			);
		} finally {
			release.resolve();
		}
		assert.equal(await settled(harness, id), "done");
		assert.match((await lastResult(harness)) ?? "", /old phase/);
		assert.equal(await settled(harness, await submitCall(harness, "guard_run", {}, "r-next")), "done");
		assert.equal(await lastResult(harness), "ran");
	});

	it("report a throwing afterTool naming its kind, and go on", async () => {
		const reported: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => void reported.push(args.join(" ")));
		try {
			const Broken = testNames.thing("broken", { version: 1, ticks: {}, input: obj({}) });
			const hooks = [
				hook(ToolTask, {
					afterTool: () => {
						throw new Error("the hook broke");
					},
				}),
			];
			world = await hookWorld(
				Broken,
				[held("b1")],
				[partFacet("test.broken", Broken, () => ({ tools: [guardRun], hooks }))],
			);
			const harness = await world.harness(context);
			assert.equal(await settled(harness, await submitCall(harness, "guard_run", {}, "r-broken")), "done");
			assert.equal(await lastResult(harness), "ran");
			assert.ok(
				reported.some((line) => line.includes("test.broken") && line.includes("the hook broke")),
				reported.join("\n"),
			);
		} finally {
			mock.restoreAll();
		}
	});

	// Astra's repro (round 1): Durable turns a throwing beforeTool into the call's block; it reports no error.
	it("block the call with a throwing beforeTool's text, reported nowhere (Durable's rule for beforeTool)", async () => {
		const reported: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => void reported.push(args.join(" ")));
		try {
			const hooks = [
				hook(ToolTask, {
					beforeTool: () => {
						throw new Error("decoder failed");
					},
				}),
			];
			world = await hookWorld(
				Guard,
				[held("g")],
				[partFacet("test.guard", Guard, () => ({ tools: [guardRun], hooks }))],
			);
			const harness = await world.harness(context);
			assert.equal(await settled(harness, await submitCall(harness, "guard_run", {}, "r-throws")), "done");
			assert.match((await lastResult(harness)) ?? "", /Tool call blocked: decoder failed/);
			assert.ok(!reported.some((line) => line.includes("decoder failed")), reported.join("\n"));
		} finally {
			mock.restoreAll();
		}
	});
});

/** A kind whose part gives one tool, `tools_run`. */
const Tools = testNames.thing("tools", { version: 1, ticks: {}, input: obj({}) });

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
			direct: true,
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

/** A world holding the model provider and `Tools`, with the facet `toolsFacet(waits)` and `facets`. */
const toolsWorld = (options: { waits?: boolean; at?: string; facets?: WorldOptions["facets"] } = {}) =>
	harnessWorld(context, {
		holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Tools.name]: [] }),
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
	return await harness.submit(undefined, { text: "run", requestId, author: SENDER }, context);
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
		await eventually(
			() => extensions(harness),
			(installed) => installed.find(({ name }) => name === Tools.name) !== old,
		);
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
		const before = (await extensions(harness)).map(({ name }) => name).sort();
		await world.reload("pi.things", context);
		const id = await submitRun(harness, "r-things");
		assert.equal(await settled(harness, id), "done");
		// The same extensions (the things plugin's own contributed anew by its reload, so installed in a new place).
		assert.deepEqual((await extensions(harness)).map(({ name }) => name).sort(), before);
	});
});

describe("a tool's Chord calls", () => {
	it("run as the session's worker: every phase context carries the worker's host", async () => {
		const Who = testNames.thing("who", { version: 1, ticks: {}, input: obj({}) });
		const who = defineTool({
			name: "who_am_i",
			direct: true,
			description: "Answers who the tool acts as.",
			parameters: obj({}),
			execute: async (_args, _api, ctx) => ({
				output: [{ type: "text", text: await chord(async (scope) => JSON.stringify(scope.principal), ctx) }],
			}),
		});
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Who.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.who", Who, () => ({ tools: [who] }))],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([
			fauxAssistantMessage([fauxToolCall("who_am_i", {})], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		const id = await harness.submit(undefined, { text: "who", requestId: "r-who", author: SENDER }, context);
		assert.equal(await settled(harness, id), "done");
		assert.deepEqual(
			(await transcript(harness)).results.map((text) => JSON.parse(text)),
			[{ kind: "worker", session: world.session }],
		);
	});

	it("releases what a tool held with `hold` once its invocation ends, also on success", async () => {
		const Keep = testNames.thing("keep", { version: 1, ticks: {}, input: obj({}) });
		const Kept = testNames.local("kept", { version: 1, params: {}, members: {} });
		let ref: Reference<typeof Kept> | undefined;
		const keep = defineTool({
			name: "keep",
			direct: true,
			description: "Holds an object for its call.",
			parameters: obj({}),
			execute: async (_args, _api, ctx) => {
				ref = hold(Kept, {}, ctx);
				await until(ref.state, (state) => state.kind === "live", ctx);
				return { output: [{ type: "text", text: "kept" }] };
			},
		});
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Keep.name]: [] }),
			settings: SETTINGS,
			facets: [
				partFacet("test.keep", Keep, () => ({ tools: [keep] })),
				{ name: "test.kept", facet: defineFacet((host) => host.serve(Kept, () => ({}))) },
			],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([
			fauxAssistantMessage([fauxToolCall("keep", {})], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		const id = await harness.submit(undefined, { text: "keep", requestId: "r-keep", author: SENDER }, context);
		assert.equal(await settled(harness, id), "done");
		assert.equal(ref?.state.value.kind, "ended");
	});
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
			await eventually(
				() => resumed.durable.commit((tx) => tx.task(napper), context),
				(task) => task?.state.status === "terminal",
			);
		} finally {
			await world.stop(context);
			await first.close(context);
		}
	});

	it("after a crash mid-run, Durable's open reads the harness's settings without a report", async (t) => {
		// Durable's open publishes the commit that puts the cut-off run back to pending, and reads the harness's settings
		// for it: their selection names code mode, which must exist by then (else a reported TypeError).
		const first = await toolsWorld();
		world = first;
		const id = await submitRun(await first.harness(context), "r-crash");
		await entered.promise;
		// What a crash now leaves on disk: the store as it is, the run's tasks running.
		const crashed = join(await mkdtemp(join(tmpdir(), "pi-roam-crash-")), "store.sqlite");
		t.after(() => rm(dirname(crashed), { recursive: true, force: true }));
		{
			using db = new DatabaseSync(first.path, { readOnly: true });
			db.exec(`VACUUM INTO '${crashed.replaceAll("'", "''")}'`);
		}
		await first.close(context);
		const reported: string[] = [];
		mock.method(console, "error", (...args: unknown[]) => void reported.push(args.join(" ")));
		try {
			world = await toolsWorld({ at: crashed });
			assert.equal(await settled(await world.harness(context), id), "done");
			assert.deepEqual(
				reported.filter((line) => line.includes("pi-roam harness")),
				[],
				"no harness report while Durable opens on a crash's store",
			);
		} finally {
			mock.restoreAll();
		}
	});
});

describe("deadlines at a restart", () => {
	it("resume nothing before work resumes: a due sleep waits for the holding", async (t) => {
		const first = await harnessWorld(context, { standIn: false, facets: [napping] });
		world = first;
		const harness = await first.harness(context);
		const napper = await harness.durable.commit(
			(tx) =>
				tx.createTask(Napper, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		const { wakeAt } = await until(harness.deadline, ({ wakeAt }) => wakeAt !== undefined, context);
		await first.stop(context);
		// Durable takes its clock at open. Restart just before the stored deadline, then cross only that
		// deadline: 500 ms is short of the activation and ready bounds, no other task is running.
		t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: wakeAt! - 300 });
		world = await harnessWorld(context, { facets: [napping], at: first.path });
		try {
			const resumed = await world.harness(context);
			const status = async () => (await resumed.durable.commit((tx) => tx.task(napper), context))?.state.status;
			const busy = await world.host.registry(WorkerBusy, context);
			await until(busy, (value) => value === 1, within("sleep restored", context));
			assert.equal(resumed.deadline.value.wakeAt, wakeAt);
			// Past the nap's deadline, with no holding yet: the sleep stays.
			t.mock.timers.tick(500);
			assert.equal(await scheduling(world), "paused");
			assert.equal(await status(), "sleeping");
			world.hold(holdingOf({}));
			world.settle(SETTINGS);
			await until(busy, (value) => value === 0, within("sleep finished", context));
			assert.equal(await status(), "terminal");
		} finally {
			// Durable captured Date.now at open. Stop it before resetting the clock it uses.
			await world.stop(context);
			t.mock.timers.reset();
			await first.close(context);
		}
	});
});

describe("the ready bound", () => {
	// Waits out `READY_MS` (10 s): a slow case, every gate runs it in a lane of its own.
	it(
		"bounds the whole wait: past READY_MS work resumes and a submit goes on, reported (slow)",
		{ timeout: 30_000 },
		async () => {
			const reported: string[] = [];
			mock.method(console, "error", (...args: unknown[]) => void reported.push(args.join(" ")));
			const Stuck = testNames.thing("stuck", { version: 1, ticks: {}, input: obj({}) });
			const effect = Promise.withResolvers<void>();
			world = await harnessWorld(context, {
				holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Stuck.name]: [] }),
				settings: SETTINGS,
				facets: [
					partFacet("test.stuck", Stuck, () => ({
						tasks: [sleeping("test.stuck.task", 1000)],
						ready: () => new Promise<void>(() => {}),
						// It must outlive any one submit: it runs in the harness's context, which no caller cancels.
						effect: () => effect.promise,
					})),
				],
			});
			try {
				const harness = await world.harness(context);
				FAUX.setResponses([fauxAssistantMessage("late")]);
				const started = performance.now();
				const id = await harness.submit(undefined, { text: "hi", requestId: "r-late", author: SENDER }, context);
				assert.ok(performance.now() - started >= READY_MS - 100);
				assert.equal(await scheduling(world), "running");
				assert.equal(await settled(harness, id), "done");
				assert.ok(
					reported.some((line) => line.includes(`the parts not ready in ${READY_MS} ms`)),
					reported.join("\n"),
				);
				// The effect hasn't run: the part's new task stays out.
				assert.deepEqual((await extensions(harness)).find(({ name }) => name === Stuck.name)?.tasks, []);
			} finally {
				effect.resolve();
				mock.restoreAll();
			}
		},
	);

	it("rejects at once when the caller cancels, whatever a part's effect does", async () => {
		const Stuck = testNames.thing("stuck", { version: 1, ticks: {}, input: obj({}) });
		const effect = Promise.withResolvers<void>();
		world = await harnessWorld(context, {
			holding: holdingOf({ [Stuck.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.stuck", Stuck, () => ({ effect: () => effect.promise }))],
		});
		try {
			const harness = await world.harness(context);
			const reported: string[] = [];
			mock.method(console, "error", (...args: unknown[]) => void reported.push(args.join(" ")));
			const gone = new Error("the caller went");
			const { context: cancelled, cancel } = withCancel(context);
			const started = performance.now();
			const submitting = assert.rejects(
				harness.submit(undefined, { text: "hi", requestId: "r-cancel", author: SENDER }, cancelled),
				(error) => error === gone,
			);
			await turn();
			cancel(gone);
			await submitting;
			assert.ok(performance.now() - started < 1000);
			assert.ok(!reported.some((line) => line.includes("not ready")), reported.join("\n"));
		} finally {
			effect.resolve();
			mock.restoreAll();
		}
	});

	it("waits for the holding's current value: one published during the wait is waited for too", async () => {
		const Part = testNames.thing("part", { version: 1, ticks: {}, input: obj({}) });
		const first = Promise.withResolvers<void>();
		const second = Promise.withResolvers<void>();
		const updated = Promise.withResolvers<void>();
		world = await harnessWorld(context, {
			holding: holdingOf({ [Part.name]: [] }),
			settings: SETTINGS,
			facets: [
				partFacet("test.part", Part, (things) => {
					if (things.length > 0) updated.resolve();
					return { ready: () => (things.length > 0 ? second : first).promise };
				}),
			],
		});
		try {
			await world.harness(context);
			world.hold(holdingOf({ [Part.name]: [PROVIDER] }));
			await updated.promise;
			first.resolve();
			await turn();
			assert.equal(await scheduling(world), "paused");
			second.resolve();
			await eventually(
				() => scheduling(world!),
				(state) => state === "running",
			);
		} finally {
			first.resolve();
			second.resolve();
		}
	});

	it("waits for a kind a holding applied during the wait gives: its new part's ready before resume", async () => {
		// Astra's repro (review round 2), with the parts' wait in the place of the settings drain.
		const First = testNames.thing("first", { version: 1, ticks: {}, input: obj({}) });
		const Gate = testNames.thing("gate", { version: 1, ticks: {}, input: obj({}) });
		const first = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const given = Promise.withResolvers<void>();
		world = await harnessWorld(context, {
			holding: holdingOf({ [First.name]: [] }),
			settings: SETTINGS,
			facets: [
				partFacet("test.first", First, () => ({ ready: () => first.promise })),
				partFacet("test.gate", Gate, (things) => {
					if (things.length === 0) return {};
					given.resolve();
					return { ready: () => gate.promise };
				}),
			],
		});
		try {
			await world.harness(context);
			world.hold(holdingOf({ [First.name]: [], [Gate.name]: [PROVIDER] }));
			await given.promise;
			first.resolve();
			await turn();
			assert.equal(await scheduling(world), "paused", "the new kind's part not ready");
			gate.resolve();
			await eventually(
				() => scheduling(world!),
				(state) => state === "running",
			);
		} finally {
			first.resolve();
			gate.resolve();
		}
	});

	it("isolates a part whose ready fails: another part's effect is still waited for", async () => {
		const Bad = testNames.thing("bad", { version: 1, ticks: {}, input: obj({}) });
		const Slow = testNames.thing("slow", { version: 1, ticks: {}, input: obj({}) });
		const entered = Promise.withResolvers<void>();
		const done = Promise.withResolvers<void>();
		world = await harnessWorld(context, {
			holding: holdingOf({ [Bad.name]: [], [Slow.name]: [] }),
			settings: SETTINGS,
			facets: [
				partFacet("test.bad", Bad, () => ({ ready: () => Promise.reject(new Error("ready failed")) })),
				partFacet("test.slow", Slow, () => ({
					effect: async () => {
						entered.resolve();
						await done.promise;
					},
				})),
			],
		});
		try {
			await world.harness(context);
			await entered.promise;
			await turn();
			assert.equal(await scheduling(world), "paused");
			done.resolve();
			await eventually(
				() => scheduling(world!),
				(state) => state === "running",
			);
		} finally {
			done.resolve();
		}
	});
});

/** The runner plugin on the worker: it stops the worker once idle for its idle time. */
const RUNNER = await pluginFacet(builtInPlugin("runner"), "worker", context);

/** A task that sleeps until its input (an epoch time), then ends. */
const SleepUntil = defineTask<number, { phase: "sleep" } | { phase: "end" }, null>({
	name: "test.sleep-until",
	version: 1,
	initial: () => ({ phase: "sleep" }),
	phases: {
		sleep: (task, runtime, ctx) => runtime.sleepUntil(task.input, { phase: "end" }, ctx),
		end: (_task, runtime, ctx) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), ctx),
	},
	abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
});

describe("the runner's idle stop", () => {
	// Astra, ERNDL-1250 worker-end recheck: the idle stop's timer, armed before the worker started ending, fired and
	// stopped it while its end still owed a step; an idle worker that isn't ending still stops.
	it("never stops an ending worker, a timer armed before the end included; an idle one stops", async (t) => {
		// The runner arms at startup. Move its clock only after startup, with no pending holds or calls.
		const idleMs = 100;
		t.mock.timers.enable({ apis: ["setTimeout"] });
		world = await harnessWorld(context, { standIn: false, idleMs, facets: [RUNNER] });
		await world.harness(context);
		const runtime = (await world.host.registry(WorkerRuntime, context)).value;
		// Idle from the start (nothing held or busy): let the idle check arm its timer before the end.
		await turn();
		const step = Promise.withResolvers<void>();
		runtime.atEnd(() => step.promise);
		runtime.end();
		try {
			t.mock.timers.tick(idleMs * 5);
			assert.equal(world.closes(), 0, "the idle stop stood down: the end owes its step");
		} finally {
			t.mock.timers.reset();
			step.resolve();
		}
		await eventually(
			() => world!.closes(),
			(count) => count === 1,
		);
		// The control: an idle worker that isn't ending stops after its idle time.
		await world.close(context);
		world = await harnessWorld(context, { standIn: false, idleMs, facets: [RUNNER] });
		await world.harness(context);
		await eventually(
			() => world!.closes(),
			(count) => count === 1,
		);
	});

	it("waits while a sleep is armed, and stops the worker once none is", async (t) => {
		const plugin = defineFacet((_host, self) =>
			self.contribute(HarnessPlugins, [defineExtension({ name: "test.sleeps", tasks: [Sleeper] })]),
		);
		const idleMs = 100;
		// Capture the runner's first timer too. The worker's only deadline at the tick is an hour away.
		t.mock.timers.enable({ apis: ["setTimeout"] });
		world = await harnessWorld(context, {
			standIn: false,
			idleMs,
			facets: [{ name: "test.plugin", facet: plugin }, RUNNER],
		});
		const harness = await world.harness(context);
		const sleeper = await harness.durable.commit(
			(tx) =>
				tx.createTask(Sleeper, null, { ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID }),
			context,
		);
		await until(harness.deadline, ({ wakeAt }) => wakeAt !== undefined, context);
		// Several idle times pass with every task parked: the armed sleep keeps the worker.
		await turn();
		t.mock.timers.tick(idleMs * 5);
		assert.equal(world.closes(), 0);
		t.mock.timers.reset();
		await harness.durable.abortTask(sleeper, context);
		await eventually(
			() => world!.closes(),
			(count) => count === 1,
		);
	});

	it("stops a worker once its last sleep ran", async () => {
		const plugin = defineFacet((_host, self) =>
			self.contribute(HarnessPlugins, [defineExtension({ name: "test.sleeps", tasks: [SleepUntil] })]),
		);
		world = await harnessWorld(context, {
			standIn: false,
			idleMs: 50,
			facets: [{ name: "test.plugin", facet: plugin }, RUNNER],
		});
		const harness = await world.harness(context);
		await harness.durable.commit(
			(tx) =>
				tx.createTask(SleepUntil, Date.now() + 100, {
					ownership: { kind: "conversation" },
					conversationId: ROOT_CONVERSATION_ID,
				}),
			context,
		);
		await until(harness.deadline, ({ wakeAt }) => wakeAt !== undefined, context);
		const closes = world.closes();
		await eventually(
			() => world!.closes(),
			(count) => count > closes,
		);
		assert.equal(harness.deadline.value.wakeAt, undefined);
	});
});

/** A source a part follows (`againWhen`): a writable of a host-lifetime object, served on the test worker. */
const Source = testNames.local("source", { version: 1, params: {}, members: {} });

/** A kind whose part follows `Source` and holds it through the session. */
const Followed = testNames.thing("followed", { version: 1, ticks: {}, input: obj({}) });

describe("GC", () => {
	for (const hang of ["effect", "ready"] as const) {
		it(`lets go of cancelled submits at once, while the ${hang} they waited for still runs`, async () => {
			// Astra's repros (review rounds 2 and 3): a hanging effect, a part's shared `ready: () => loading`.
			const Hang = testNames.thing("hang", { version: 1, ticks: {}, input: obj({}) });
			const loading = Promise.withResolvers<void>();
			const started = Promise.withResolvers<void>();
			const waits = async () => {
				started.resolve();
				await loading.promise;
			};
			world = await harnessWorld(context, {
				holding: holdingOf({ [Hang.name]: [] }),
				settings: SETTINGS,
				facets: [partFacet("test.hang", Hang, () => (hang === "effect" ? { effect: waits } : { ready: waits }))],
			});
			try {
				const harness = await world.harness(context);
				await started.promise;
				const submitted = async (i: number) => {
					const caller = { i };
					const { context: own, cancel } = withCancel(withContextValue(CALLER, caller, context));
					const submitting = harness.submit(
						undefined,
						{ text: "hi", requestId: `r-gone-${i}`, author: SENDER },
						own,
					);
					await turn();
					// The reason carries the caller too: what a waiter left on the shared work would keep.
					cancel(Object.assign(new Error("the caller went"), { caller }));
					await assert.rejects(submitting, /the caller went/);
					return new WeakRef(caller);
				};
				const refs: WeakRef<object>[] = [];
				for (let i = 0; i < 12; i++) refs.push(await submitted(i));
				assert.ok(await collected(refs), `${refs.filter((ref) => ref.deref()).length} of 12 callers kept`);
			} finally {
				loading.resolve();
			}
		});
	}

	/** What the parts gave, weakly: per call of the part, its result, tool, `again`'s refresh and the objects. */
	let given: { result: WeakRef<object>; tool: WeakRef<object>; refresh?: WeakRef<object>; objects: WeakRef<object> }[];
	/** The source's writable, once served. */
	let source: Writable<number> | undefined;
	/** The reference the part's effect held (`hold`, for its context's life). */
	let held: WeakRef<Reference<typeof Source>> | undefined;

	const followed = {
		name: "test.followed",
		facet: defineFacet((host, self) => {
			host.serve(Source, (_params, object) => {
				source = object.writable(0);
				return {};
			});
			thingHarness(self, Followed, (_things, objects) => {
				const tool = defineTool({
					name: "followed_read",
					direct: true,
					description: "Reads.",
					parameters: obj({}),
					execute: async () => ({ output: [] }),
				});
				const entry: (typeof given)[number] = {
					result: new WeakRef({}),
					tool: new WeakRef(tool),
					objects: new WeakRef(objects),
				};
				const result: HarnessPart = {
					tools: [tool],
					// Held for the effect's context: released when the part function goes or the harness closes.
					effect: async (_h, ctx) => {
						held ??= new WeakRef(hold(Source, {}, ctx));
					},
					...(source === undefined
						? {}
						: {
								again: (refresh: () => void) => {
									entry.refresh = new WeakRef(refresh);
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
		held = undefined;
		world = await harnessWorld(context, {
			holding: holdingOf({ [Followed.name]: [] }),
			settings: SETTINGS,
			facets: [followed],
		});
		await world.harness(context);
		await world.host.get(Source, {}, context);
		world.hold(holdingOf({ [Followed.name]: [PROVIDER] }));
		await eventually(
			async () => given.some(({ refresh }) => refresh !== undefined),
			(held) => held,
		);
		const first = given.at(-1)!;
		// A change of what it follows gives the kind again: the first give's result, tool and watch are let go.
		source!.set(1);
		await eventually(
			async () => given.at(-1) !== first,
			(held) => held,
		);
		assert.ok(await collected([first.result, first.tool, first.refresh!]));
	});

	it("releases what a part held with `hold` when the harness closes (a reload), the worker still running", async () => {
		given = [];
		held = undefined;
		world = await harnessWorld(context, {
			holding: holdingOf({ [Followed.name]: [] }),
			settings: SETTINGS,
			facets: [followed],
		});
		await world.harness(context);
		await world.host.get(Source, {}, context);
		await eventually(
			async () => given.length > 0,
			(held) => held,
		);
		// The part's effect held it with its context, which the harness's close aborts.
		await eventually(
			async () => held?.deref() !== undefined,
			(found) => found,
		);
		const ref = held!.deref()!;
		await until(ref.state, (state) => state.kind === "live", context);
		await world.reload(HARNESS.name, context);
		// The old harness's close runs after the reload answered (its Durable closes first); an ended reference's watch
		// ends with it.
		await until(ref.state, (state) => state.kind === "ended", within("the session's hold ends", context)).catch(
			() => {},
		);
		assert.equal(ref.state.value.kind, "ended");
	});

	it("ends a hold a part made with its give's ready context once that give ends (the part given again)", async () => {
		const Keeper = testNames.thing("keeper", { version: 1, ticks: {}, input: obj({}) });
		const holds: Reference<typeof Source>[] = [];
		const keeper = {
			name: "test.keeper",
			facet: defineFacet((host, self) => {
				host.serve(Source, () => ({}));
				thingHarness(self, Keeper, () => ({
					ready: async (ctx) => void holds.push(hold(Source, {}, ctx)),
				}));
			}),
		};
		world = await harnessWorld(context, {
			holding: holdingOf({ [Keeper.name]: [] }),
			settings: SETTINGS,
			facets: [keeper],
		});
		await world.harness(context);
		await eventually(
			async () => holds.length === 1,
			(held) => held,
		);
		await until(holds[0]!.state, (state) => state.kind === "live", context);
		world.hold(holdingOf({ [Keeper.name]: [PROVIDER] }));
		await eventually(
			async () => holds[0]!.state.value.kind === "ended",
			(held) => held,
		);
	});

	it("lets go of the harness, the session's objects given and what a part held once the worker closes", async () => {
		given = [];
		held = undefined;
		world = await harnessWorld(context, {
			holding: holdingOf({ [Followed.name]: [] }),
			settings: SETTINGS,
			facets: [followed],
		});
		const harness = new WeakRef(await world.harness(context));
		await world.host.get(Source, {}, context);
		world.hold(holdingOf({ [Followed.name]: [PROVIDER] }));
		await eventually(
			async () => held !== undefined,
			(held) => held,
		);
		const refs = [harness, held!, ...given.flatMap(({ result, objects }) => [result, objects])];
		await world.close(context);
		world = undefined;
		source = undefined;
		held = undefined;
		assert.ok(await collected(refs));
	});
});

/** A board tool behind code mode (a kind's tool: a verb). */
const boardRead = defineTool({
	name: "read",
	description: "Reads a board.",
	parameters: obj({}),
	structuredOutputSchema: obj({}),
	execute: async () => ({ output: [], structuredOutput: {} }),
});

describe("the session's objects (the pair)", () => {
	it("withdraws every part and kind tool while a reference of the pair is not live, and gives them anew once it is", async () => {
		const Leased = testNames.thing("leased", { version: 1, ticks: {}, input: obj({}) });
		const Board = testNames.thing("board", { version: 1, ticks: {}, input: obj({}) });
		let calls = 0;
		const seen: SessionObjects[] = [];
		world = await ownWorld(context, {
			holding: holdingOf({ [Leased.name]: [PROVIDER] }),
			settings: SETTINGS,
			facets: [
				partFacet("test.leased", Leased, (_things, objects) => {
					calls++;
					seen.push(objects);
					return {};
				}),
				{
					name: "test.board",
					facet: defineFacet((_host, self) =>
						thingTools(self, Board, { description: "Boards.", tools: () => [boardRead] }),
					),
				},
			],
		});
		const harness = await world.harness(context);
		const installed = async () => (await extensions(harness)).map(({ name }) => name);
		await eventually(installed, (names) => names.includes(Leased.name) && names.includes(Board.name));
		assert.deepEqual([seen[0]!.here, seen[0]!.agent], [world.pair!.here, world.pair!.agent]);
		const before = calls;
		// The session's own agents' row unset: neither their workspace nor their agent thing admits them any more.
		const things = world.sessions!.n.things;
		const party = { kind: "agent", session: world.session } as const;
		await things.unsetRole({ workspace: world.session, party }, context);
		await until(world.pair!.here.state, (state) => state.kind !== "live", within("the workspace denied", context));
		await eventually(installed, (names) => !names.includes(Leased.name) && !names.includes(Board.name));
		assert.equal(calls, before, "no part is called while the pair is down");
		const own = { kind: "system", as: "own-agents" } as const;
		await things.setRole({ workspace: world.session, party, role: "editor", source: own, by: own }, context);
		await eventually(installed, (names) => names.includes(Leased.name) && names.includes(Board.name));
		assert.ok(calls > before, "every part given anew");
		assert.equal(seen.at(-1), seen[0], "the same pair: the same objects");
	});
});

describe("a withdrawn holding", () => {
	it("uninstalls the kinds and stops their watches when the holding's plugin goes", async () => {
		const Leased = testNames.thing("leased", { version: 1, ticks: {}, input: obj({}) });
		let stops = 0;
		let calls = 0;
		world = await harnessWorld(context, {
			holding: holdingOf({ [Leased.name]: [PROVIDER] }),
			settings: SETTINGS,
			facets: [
				partFacet("test.leased", Leased, () => {
					calls++;
					return { again: () => () => void stops++ };
				}),
			],
		});
		const harness = await world.harness(context);
		await eventually(
			() => extensions(harness),
			(installed) => installed.some(({ name }) => name === Leased.name),
		);
		await world.reload(
			"test.session",
			context,
			defineFacet(() => {}),
		);
		await eventually(
			() => extensions(harness),
			(installed) => !installed.some(({ name }) => name === Leased.name),
		);
		assert.equal(stops, 1);
		assert.ok((await extensions(harness)).some(({ name }) => name === "fit-images"));
		// Nothing is given while there is no holding: the part is not called again.
		assert.equal(calls, 1);
	});
});

describe("the models", () => {
	it("gives the root the session's model once its provider offers it, not before", async () => {
		world = await harnessWorld(context, { holding: holdingOf({}), settings: SETTINGS });
		const harness = await world.harness(context);
		await eventually(
			() => scheduling(world!),
			(state) => state === "running",
		);
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		assert.equal((await root.agent(context)).model, undefined);
		world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER] }));
		await eventually(
			() => root.agent(context),
			(agent) => agent.model?.provider === FAUX.provider.id,
		);
	});

	it("changes a running conversation's model only once the models have it: its next request uses it", async () => {
		// Astra's must 2 (review round 4): an on-demand model configured before it existed failed `no_model`.
		const Late = testNames.thing("late", { version: 1, ticks: {}, input: obj({}) });
		const paused = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const pause = defineTool({
			name: "late_pause",
			direct: true,
			description: "Pauses.",
			parameters: obj({}),
			execute: async () => {
				paused.resolve();
				await resume.promise;
				return { output: [{ type: "text", text: "ok" }] };
			},
		});
		const late = fauxProvider({ provider: LATE, models: [{ id: "m9" }] });
		let offered = false;
		let refresh: (() => void) | undefined;
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Late.name]: [] }),
			settings: SETTINGS,
			facets: [
				partFacet("test.late", Late, () => ({
					tools: [pause],
					providers: offered ? [late.provider] : [],
					again: (asked) => {
						refresh = asked;
						return () => {};
					},
				})),
			],
		});
		try {
			const harness = await world.harness(context);
			const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
			FAUX.setResponses([fauxAssistantMessage([fauxToolCall("late_pause", {})], { stopReason: "toolUse" })]);
			late.setResponses([fauxAssistantMessage("from m9")]);
			const id = await harness.submit(undefined, { text: "go", requestId: "r-late", author: SENDER }, context);
			await paused.promise;
			world.settle({
				...SETTINGS,
				conversations: new Map([
					[ROOT_CONVERSATION, { model: { ...CHOICE, provider: LATE, model: ids.model("m9") } }],
				]),
			});
			await harness.ready(context);
			// The models don't have it yet: the conversation keeps its model.
			assert.equal((await root.agent(context)).model?.modelId, "m1");
			offered = true;
			refresh!();
			await eventually(
				() => root.agent(context),
				(agent) => agent.model?.modelId === "m9",
			);
			resume.resolve();
			assert.equal(await settled(harness, id), "done");
			assert.equal((await transcript(harness)).answers.at(-1), "from m9");
		} finally {
			resume.resolve();
		}
	});

	for (const offered of [false, true])
		it(`never writes a choice withdrawn ${offered ? "after" : "before"} its model was offered while a follow was held up`, async () => {
			// Astra's must 2 of review round 5 and must 1 of round 6: a follow held up behind another write wrote a choice
			// a newer row had withdrawn (and, in round 6, whose definition was gone): the next request ended `no_model`.
			const Late = testNames.thing("late", { version: 1, ticks: {}, input: obj({}) });
			const late = fauxProvider({ provider: LATE, models: [{ id: "b" }] });
			let given = offered;
			let refresh: (() => void) | undefined;
			world = await harnessWorld(context, {
				holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Late.name]: [] }),
				settings: SETTINGS,
				facets: [
					partFacet("test.late", Late, () => ({
						providers: given ? [late.provider] : [],
						again: (asked) => {
							refresh = asked;
							return () => {};
						},
					})),
				],
			});
			const harness = await world.harness(context);
			const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
			await eventually(
				() => root.agent(context),
				(agent) => agent.model?.modelId === "m1",
			);
			const other = await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
			// The follow's write of the other conversation's compaction waits behind another commit until released.
			const entered = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const commit = harness.durable.commit.bind(harness.durable);
			let gate = true;
			mock.method(harness.durable, "commit", async (...args: Parameters<typeof commit>) => {
				if (gate) {
					gate = false;
					entered.resolve();
					await release.promise;
				}
				return commit(...args);
			});
			try {
				const compaction = { reserveTokens: 512, keepRecentTokens: 1000 };
				const b = { ...CHOICE, provider: LATE, model: ids.model("b") };
				world.settle({
					...SETTINGS,
					conversations: new Map([
						[ROOT_CONVERSATION, { model: b }],
						[conversationKey(other.id), { compaction }],
					]),
				});
				await entered.promise;
				world.settle({
					...SETTINGS,
					conversations: new Map([
						[conversationKey(other.id), { compaction: { ...compaction, reserveTokens: 513 } }],
					]),
				});
				given = !offered;
				refresh!();
				release.resolve();
				await eventually(
					() => other.agent(context),
					(agent) => agent.compaction?.reserveTokens === 513,
				);
				const asked: string[] = [];
				FAUX.setResponses([
					(_context, _options, _state, model) => {
						asked.push(model.id);
						return fauxAssistantMessage("ok");
					},
				]);
				const id = await harness.submit(
					undefined,
					{ text: "trace", requestId: "r-withdrawn", author: SENDER },
					context,
				);
				assert.equal(await settled(harness, id), "done");
				assert.deepEqual(asked, ["m1"]);
			} finally {
				release.resolve();
				mock.restoreAll();
			}
		});

	it("gives a root without a model the session's model as it is when the models have it, not the one it was made with", async () => {
		// Astra's must 1 (review round 8): the root took both the session's new model and the one it was made with in one
		// pass, the latter last, and kept the old model.
		world = await harnessWorld(context, { holding: holdingOf({}), settings: SETTINGS });
		const harness = await world.harness(context);
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		const other = await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		assert.equal((await root.agent(context)).model, undefined);
		world.settle({ ...SETTINGS, model: { ...CHOICE, model: ids.model("m2") } });
		await turn();
		world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER] }));
		const asked: string[] = [];
		FAUX.setResponses([
			(_context, _options, _state, model) => {
				asked.push(model.id);
				return fauxAssistantMessage("ok");
			},
		]);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r-root", author: SENDER }, context);
		assert.equal(await settled(harness, id), "done");
		assert.deepEqual(asked, ["m2"]);
		// Another top-level conversation keeps the model it was made with.
		assert.equal((await other.agent(context)).model?.modelId, "m1");
	});

	it("writes nothing of a pass whose choice is withdrawn while it stages its writes", async () => {
		// Astra's must 2 (review round 8): the pair was checked before staging; a withdrawal during it still committed B,
		// and the next request ended `no_model` though m1 was there.
		const Late = testNames.thing("late", { version: 1, ticks: {}, input: obj({}) });
		const late = fauxProvider({ provider: LATE, models: [{ id: "b" }] });
		let given = true;
		let refresh: (() => void) | undefined;
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Late.name]: [] }),
			settings: SETTINGS,
			facets: [
				partFacet("test.late", Late, () => ({
					providers: given ? [late.provider] : [],
					again: (asked) => {
						refresh = asked;
						return () => {};
					},
				})),
			],
		});
		const harness = await world.harness(context);
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		await eventually(
			() => root.agent(context),
			(agent) => agent.model?.modelId === "m1",
		);
		const made = await harness.durable.commit(async (tx) => {
			const conversations: ConversationId[] = [];
			for (let i = 0; i < 64; i++)
				conversations.push((await tx.createConversation({ ownership: { kind: "ownerless" } })).id);
			return conversations;
		}, context);
		const compaction = { reserveTokens: 512, keepRecentTokens: 1000 };
		const entries = made.map((id): [ConversationKey, Own] => [conversationKey(id), { compaction }]);
		// The pass's first agent document opened: it stages its writes.
		const staging = Promise.withResolvers<void>();
		const commit = harness.durable.commit.bind(harness.durable);
		let first = true;
		mock.method(harness.durable, "commit", <T>(change: (tx: Tx) => T | Promise<T>, ctx: Context) => {
			if (!first) return commit(change, ctx);
			first = false;
			return commit((tx) => {
				// The transaction's document reads, observed (neither delayed nor reordered).
				const observed = tx as unknown as { doc(...args: unknown[]): Promise<unknown> };
				const doc = observed.doc.bind(tx);
				observed.doc = (...args) => {
					if (args[0] === AgentDoc) staging.resolve();
					return doc(...args);
				};
				return change(tx);
			}, ctx);
		});
		try {
			world.settle({
				...SETTINGS,
				conversations: new Map([
					...entries,
					[ROOT_CONVERSATION, { model: { ...CHOICE, provider: LATE, model: ids.model("b") } }],
				]),
			});
			await staging.promise;
			world.settle({ ...SETTINGS, conversations: new Map(entries) });
			given = false;
			refresh!();
			await eventually(
				async () => (await harness.durable.conversation(made[0]!, context))!.agent(context),
				(agent) => agent.compaction?.reserveTokens === 512,
			);
			const asked: string[] = [];
			FAUX.setResponses([
				(_context, _options, _state, model) => {
					asked.push(model.id);
					return fauxAssistantMessage("ok");
				},
			]);
			const id = await harness.submit(undefined, { text: "hi", requestId: "r-staged", author: SENDER }, context);
			assert.equal(await settled(harness, id), "done");
			assert.deepEqual(asked, ["m1"]);
		} finally {
			mock.restoreAll();
		}
	});

	it("runs a submit made while a pass commits on what that pass writes", async () => {
		// Astra's must 1 (review round 7): a submit right after the pass began writing ran on the old model.
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
		});
		const harness = await world.harness(context);
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		await eventually(
			() => root.agent(context),
			(agent) => agent.model?.modelId === "m1",
		);
		const m2 = { ...CHOICE, model: ids.model("m2") };
		const entries: [ConversationKey, { model: typeof m2 }][] = [];
		for (let i = 0; i < 32; i++)
			entries.push([
				conversationKey(
					(await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context)).id,
				),
				{ model: m2 },
			]);
		entries.push([ROOT_CONVERSATION, { model: m2 }]);
		// Observed only: the pass's commit is neither delayed nor reordered.
		const committing = Promise.withResolvers<void>();
		const commit = harness.durable.commit.bind(harness.durable);
		mock.method(harness.durable, "commit", (...args: Parameters<typeof commit>) => {
			const committed = commit(...args);
			committing.resolve();
			return committed;
		});
		try {
			const asked: string[] = [];
			FAUX.setResponses([
				(_context, _options, _state, model) => {
					asked.push(model.id);
					return fauxAssistantMessage("ok");
				},
			]);
			world.settle({ ...SETTINGS, conversations: new Map(entries) });
			await committing.promise;
			const id = await harness.submit(undefined, { text: "trace", requestId: "r-during", author: SENDER }, context);
			assert.equal(await settled(harness, id), "done");
			assert.deepEqual(asked, ["m2"]);
		} finally {
			mock.restoreAll();
		}
	});

	it("looks up no model at a submit while the settings and models stay as the follower reconciled them", async () => {
		// Astra's should (review round 6): each submit looked up every waiting choice, here 32 for another provider.
		const Lookups = testNames.thing("lookups", { version: 1, ticks: {}, input: obj({}) });
		const provider = fauxProvider({ provider: LATE, models: [{ id: "else" }] }).provider;
		let lookups = 0;
		const counted = {
			...provider,
			getModels: () => {
				lookups++;
				return provider.getModels();
			},
		};
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Lookups.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.lookups", Lookups, () => ({ providers: [counted] }))],
		});
		const harness = await world.harness(context);
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		await eventually(
			() => root.agent(context),
			(agent) => agent.model?.modelId === "m1",
		);
		// New conversations wait for a model the other provider doesn't have.
		world.settle({ ...SETTINGS, model: { ...CHOICE, provider: LATE, model: ids.model("b") } });
		FAUX.setResponses(Array.from({ length: 5 }, () => fauxAssistantMessage("ok")));
		const run = async (i: number) =>
			assert.equal(
				await settled(
					harness,
					await harness.submit(undefined, { text: "hi", requestId: `r-${i}`, author: SENDER }, context),
				),
				"done",
			);
		await run(0);
		for (let i = 0; i < 32; i++)
			await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		lookups = 0;
		for (let i = 1; i <= 4; i++) await run(i);
		assert.equal(lookups, 0);
	});

	it("lets a submit right after a model provider is held reach the model the root has", async () => {
		world = await harnessWorld(context, { holding: holdingOf({}), settings: SETTINGS });
		const harness = await world.harness(context);
		await eventually(
			() => scheduling(world!),
			(state) => state === "running",
		);
		world.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER] }));
		FAUX.setResponses([fauxAssistantMessage("held")]);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r-join", author: SENDER }, context);
		assert.equal(await settled(harness, id), "done");
	});

	it("writes a conversation's changed own choice into its agent at once, also mid-run; a submit configures nothing", async () => {
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
		});
		const harness = await world.harness(context);
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		await eventually(
			() => root.agent(context),
			(agent) => agent.model?.modelId === "m1",
		);
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		FAUX.setResponses([
			async () => {
				entered.resolve();
				await gate.promise;
				return fauxAssistantMessage("first");
			},
		]);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r-mid", author: SENDER }, context);
		await entered.promise;
		world.settle({
			...SETTINGS,
			conversations: new Map([[ROOT_CONVERSATION, { model: { ...CHOICE, model: ids.model("m2") } }]]),
		});
		await eventually(
			() => root.agent(context),
			(agent) => agent.model?.modelId === "m2",
		);
		gate.resolve();
		await settled(harness, id);
		// A changed session model is for new top-level conversations: the root keeps its agent, also at a submit.
		world.settle({ ...SETTINGS, model: { ...CHOICE, model: ids.model("m3") }, conversations: new Map() });
		FAUX.setResponses([fauxAssistantMessage("second")]);
		await settled(
			harness,
			await harness.submit(undefined, { text: "again", requestId: "r-kept", author: SENDER }, context),
		);
		assert.equal((await root.agent(context)).model?.modelId, "m2");
	});

	it("leaves a running stream its Models when the providers change", async () => {
		// A kind given in the same apply as the model provider: once it is given again, so is the model provider's part.
		const Probe = testNames.thing("probe", { version: 1, ticks: {}, input: obj({}) });
		const given: number[] = [];
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Probe.name]: [] }),
			settings: SETTINGS,
			facets: [
				partFacet("test.probe", Probe, (things) => {
					given.push(things.length);
					return {};
				}),
			],
		});
		const harness = await world.harness(context);
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		FAUX.setResponses([
			async () => {
				entered.resolve();
				await gate.promise;
				return fauxAssistantMessage("kept");
			},
		]);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r-stream", author: SENDER }, context);
		await entered.promise;
		world.hold(holdingOf({ [Probe.name]: [PROVIDER] }));
		await eventually(
			async () => given.includes(1),
			(held) => held,
		);
		gate.resolve();
		assert.equal(await settled(harness, id), "done");
		assert.equal((await transcript(harness)).answers.at(-1), "kept");
	});
});

describe("Durable's run settings", () => {
	it("reach the next request from a watchable contribution, without a commit", async () => {
		let given: Writable<RunSettings> | undefined;
		const plugin = defineFacet((host) =>
			contribute(host, "test.run", (object) => {
				given = object.writable<RunSettings>({ stream: { headers: { "x-test": "one" } } });
				object.contribute(HarnessSettings, given);
			}),
		);
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
			facets: [{ name: "test.run", facet: plugin }],
		});
		const harness = await world.harness(context);
		const seen: (string | undefined)[] = [];
		const answer = (_context: unknown, options: { headers?: Record<string, string | null> } | undefined) => {
			seen.push(options?.headers?.["x-test"] ?? undefined);
			return fauxAssistantMessage("ok");
		};
		FAUX.setResponses([answer]);
		assert.equal(
			await settled(
				harness,
				await harness.submit(undefined, { text: "1", requestId: "h1", author: SENDER }, context),
			),
			"done",
		);
		given!.set({ stream: { headers: { "x-test": "two" } } });
		FAUX.setResponses([answer]);
		assert.equal(
			await settled(
				harness,
				await harness.submit(undefined, { text: "2", requestId: "h2", author: SENDER }, context),
			),
			"done",
		);
		assert.deepEqual(seen, ["one", "two"]);
		// @ts-expect-error: the extension selection is the harness's, never a run setting.
		const refused: RunSettings = { extensions: [] };
		assert.ok(refused);
	});
});

describe("a tool's environment", () => {
	it("is none where no kind gives one: Durable's tools answer an error result", async () => {
		const Files = testNames.thing("files", { version: 1, ticks: {}, input: obj({}) });
		const read = createCodingTools().tools!.find(({ name }) => name === "read")!;
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Files.name]: [] }),
			settings: { ...SETTINGS, location: { machine: ids.thing("nowhere", Machine), folder: ids.folder("/w") } },
			facets: [partFacet("test.files", Files, () => ({ tools: [{ ...read, direct: true }] }))],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([
			fauxAssistantMessage([fauxToolCall("read", { path: "a.txt" })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		const id = await harness.submit(undefined, { text: "read", requestId: "r-env", author: SENDER }, context);
		assert.equal(await settled(harness, id), "done");
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		const result = (await root.context(context)).messages.find((message) => message.role === "toolResult");
		assert.ok(result?.role === "toolResult" && result.isError, JSON.stringify(result));
	});
});

describe("where a conversation works", () => {
	it("moves at once: a run under way takes the new place from its next tool call, and the next run starts there", async () => {
		const Files = testNames.thing("files", { version: 1, ticks: {}, input: obj({}) });
		const START = { machine: ids.thing("box", Machine), folder: ids.folder("/start") };
		const MOVED = { machine: ids.thing("box", Machine), folder: ids.folder("/moved") };
		// Each call's environment: its folder as its id and working folder (no tool here reads a file).
		const seen: (string | undefined)[] = [];
		// Where the harness says the main conversation works, as each call saw it.
		const said: (string | undefined)[] = [];
		const where = defineTool({
			name: "where",
			direct: true,
			description: "Where this call runs.",
			parameters: obj({}),
			execute: async (_args, api) => {
				seen.push(api.env?.cwd);
				said.push((await world!.harness(context)).locations.value[ROOT_CONVERSATION]?.folder);
				// The first call moves the session: the run's next call works in the new place.
				if (seen.length === 1) world!.settle({ ...SETTINGS, location: MOVED });
				return { output: [{ type: "text", text: "ok" }] };
			},
		});
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Files.name]: [] }),
			settings: { ...SETTINGS, location: START },
			facets: [
				partFacet("test.files", Files, () => ({
					tools: [where],
					env: (location) => ({ id: location.folder, cwd: location.folder }) as never,
				})),
			],
		});
		const harness = await world.harness(context);
		const call = fauxAssistantMessage([fauxToolCall("where", {})], { stopReason: "toolUse" });
		FAUX.setResponses([
			call,
			call,
			fauxAssistantMessage([fauxText("ok")]),
			call,
			fauxAssistantMessage([fauxText("ok")]),
		]);
		const first = await harness.submit(undefined, { text: "one", requestId: "run-1", author: SENDER }, context);
		assert.equal(await settled(harness, first), "done");
		assert.deepEqual(seen, ["/start", "/moved"], "the run under way works in the new folder from its next call");
		assert.deepEqual(said, ["/start", "/moved"], "`locations` names where it works now");
		const second = await harness.submit(undefined, { text: "two", requestId: "run-2", author: SENDER }, context);
		assert.equal(await settled(harness, second), "done");
		assert.deepEqual(seen, ["/start", "/moved", "/moved"], "the next run starts in the new folder");
	});
});

/** Let the current publication and its microtasks finish before checking what stayed pending. */
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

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

describe("the pair across a hand-over (Unit A review r1547a)", () => {
	it("withdraws every part once the applied pair goes down while no new holding is published (Opus M1)", async () => {
		const Leased = testNames.thing("leased", { version: 1, ticks: {}, input: obj({}) });
		world = await ownWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Leased.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.leased", Leased, () => ({}))],
		});
		const harness = await world.harness(context);
		const installed = async () => (await extensions(harness)).map(({ name }) => name);
		await eventually(installed, (names) => names.includes(Leased.name));
		// A successor that has not published yet: the registry's value is undefined; the applied pair then goes down.
		world.hold(undefined);
		const party = { kind: "agent", session: world.session } as const;
		await world.sessions!.n.things.unsetRole({ workspace: world.session, party }, context);
		await until(world.pair!.here.state, (state) => state.kind !== "live", within("the workspace denied", context));
		await eventually(installed, (names) => !names.includes(Leased.name));
	});

	it("withdraws once the old holding releases its pair while its successor contributes nothing yet, and calls no part again (Astra 1)", async () => {
		const Handover = testNames.thing("handover", { version: 1, ticks: {}, input: obj({}) });
		let stops = 0;
		let again: (() => void) | undefined;
		const states: string[] = [];
		world = await harnessWorld(context, {
			holding: holdingOf({}),
			settings: SETTINGS,
			facets: [
				partFacet("test.handover", Handover, (_things, objects) => {
					states.push(objects.here.state.value.kind);
					return {
						again: (asked) => {
							again = asked;
							return () => void stops++;
						},
					};
				}),
			],
		});
		const harness = await world.harness(context);
		const installed = async () => (await extensions(harness)).some(({ name }) => name === Handover.name);
		await eventually(installed, (has) => has);
		const old = world.pair!;
		// The stand-in's successor publishes nothing; the old one released its pair at its close (no hand-over here).
		await world.reload(
			"test.session",
			context,
			defineFacet((_host, self) => self.contribute(HeldThings, undefined)),
		);
		assert.equal(old.here.state.value.kind, "ended");
		await eventually(installed, (has) => !has);
		again?.();
		assert.deepEqual({ stops, states }, { stops: 1, states: ["live"] });
	});

	it("ends what a failed effect held once its part goes (Astra 5)", async () => {
		const BadEffect = testNames.thing("bad-effect", { version: 1, ticks: {}, input: obj({}) });
		let held: Reference<typeof Source> | undefined;
		let signal: AbortSignal | undefined;
		world = await harnessWorld(context, {
			holding: holdingOf({}),
			settings: SETTINGS,
			facets: [
				{ name: "test.source", facet: defineFacet((host) => host.serve(Source, () => ({}))) },
				partFacet("test.bad-effect", BadEffect, () => ({
					effect: async (_h, ctx) => {
						signal = ctx.abortSignal;
						held = hold(Source, {}, ctx);
						throw new Error("after holding");
					},
				})),
			],
		});
		await world.harness(context);
		await eventually(
			async () => held !== undefined && signal?.aborted === true,
			(done) => done,
		);
		assert.equal(held!.state.value.kind, "ended");
	});

	it("stops following a pair whose watches still attach when it closes: no rejection, nothing told (Astra 2)", async () => {
		world = await harnessWorld(context, { holding: holdingOf({}), settings: SETTINGS });
		let told = 0;
		const applied = new AppliedHolding(() => void told++, context, LOADING_MS);
		assert.ok(applied.choose({ ...world.pair!, things: new Map() }) !== undefined);
		applied.close();
		await turn();
		assert.equal(told, 0);
	});

	it("answers a submit sent while the things plugin's reload has the pair loading, on the give it keeps (roles-1503 S2)", async () => {
		const Leased = testNames.thing("leased", { version: 1, ticks: {}, input: obj({}) });
		world = await ownWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Leased.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.leased", Leased, () => ({}))],
		});
		const harness = await world.harness(context);
		await eventually(
			async () => (await extensions(harness)).some(({ name }) => name === Leased.name),
			(has) => has,
		);
		const states: string[] = [];
		const watch = await world.pair!.here.state.watch(context);
		watch.start(async (call) => {
			if (call.kind === "value") states.push(call.value.kind);
		});
		const reloading = world.sessions!.n.world.reload("pi.things", context);
		await until(world.pair!.here.state, (state) => state.kind !== "live", within("the pair loading", context));
		// A pair only loading keeps its give for a bounded time (pair.ts): a submit now runs on the model and tools it
		// kept, and the run answers.
		FAUX.setResponses([fauxAssistantMessage([fauxText("ok")])]);
		const id = await harness.submit(undefined, { text: "hi", requestId: "r-things-reload", author: SENDER }, context);
		assert.ok(
			(await extensions(harness)).some(({ name }) => name === Leased.name),
			"the give kept while loading",
		);
		await reloading;
		assert.equal(await settled(harness, id), "done");
		await watch.stop();
		assert.deepEqual(states.slice(0, 2), ["loading", "live"]);
	});
	it("starts no submitted request while the pair is down: the submit waits until it is live again (its model's provider given)", async () => {
		world = await ownWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
		});
		const harness = await world.harness(context);
		// A first run: the conversation's model is configured (a later submit has no model change to wait for).
		FAUX.setResponses([fauxAssistantMessage([fauxText("first")])]);
		const first = await harness.submit(undefined, { text: "hi", requestId: "r-up", author: SENDER }, context);
		assert.equal(await settled(harness, first), "done");
		const things = world.sessions!.n.things;
		const party = { kind: "agent", session: world.session } as const;
		await things.unsetRole({ workspace: world.session, party }, context);
		await eventually(
			async () => (await extensions(harness)).some(({ name }) => name === ModelProviderKind.name),
			(has) => !has,
		);
		FAUX.setResponses([fauxAssistantMessage([fauxText("ok")])]);
		let submitted = false;
		const submitting = harness
			.submit(undefined, { text: "hi", requestId: "r-down", author: SENDER }, context)
			.then((id) => {
				submitted = true;
				return id;
			});
		await turn();
		assert.equal(submitted, false, "the submit waits while the pair is down");
		const own = { kind: "system", as: "own-agents" } as const;
		await things.setRole({ workspace: world.session, party, role: "editor", source: own, by: own }, context);
		assert.equal(await settled(harness, await submitting), "done");
	});
});

describe("a pair only loading keeps its give, for a bounded time", () => {
	const Waits = testNames.thing("waits", { version: 1, ticks: {}, input: obj({}) });

	/**
	 * A world whose `wait_loading` tool returns once `here` is `loading`, with the extensions installed at that moment
	 * (what the run's next request is built from).
	 */
	const loadingWorld = async () => {
		const whileLoading: string[][] = [];
		let entered = Promise.withResolvers<void>();
		const tool = defineTool({
			name: "wait_loading",
			direct: true,
			description: "Waits until the session's workspace is loading.",
			parameters: obj({}),
			execute: async (_args, _api, ctx) => {
				entered.resolve();
				await until(world!.pair!.here.state, (state) => state.kind === "loading", ctx);
				whileLoading.push((await extensions(await world!.harness(ctx))).map(({ name }) => name));
				return { output: [{ type: "text", text: "loading" }] };
			},
		});
		world = await ownWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Waits.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.waits", Waits, () => ({ tools: [tool] }))],
		});
		return {
			harness: await world.harness(context),
			whileLoading,
			entered: () => entered.promise,
			run: async (requestId: string) => {
				entered = Promise.withResolvers<void>();
				FAUX.setResponses([
					fauxAssistantMessage([fauxToolCall("wait_loading", {})], { stopReason: "toolUse" }),
					fauxAssistantMessage([fauxText("done")]),
				]);
				return world!
					.harness(context)
					.then((harness) => harness.submit(undefined, { text: "go", requestId, author: SENDER }, context));
			},
		};
	};

	it("keeps a running request's model and tools while the things plugin's reload has the pair loading", async () => {
		const w = await loadingWorld();
		const id = await w.run("r-reload");
		await w.entered();
		// The things plugin reloads on the server: `here` goes `loading`, the tool returns, the next request follows.
		const reloading = world!.sessions!.n.world.reload("pi.things", context);
		assert.equal(await settled(w.harness, id), "done", "the run's next request had its model");
		await reloading;
		assert.ok(
			[Waits.name, ModelProviderKind.name].every((name) => w.whileLoading[0]!.includes(name)),
			"its tools and its model provider stayed while the pair was loading",
		);
	});

	// Keep the real LOADING_MS (5 s) here; the sessions tests advance this timer on link loss.
	it("withdraws once the pair stays loading past the bound (slow)", async () => {
		const w = await loadingWorld();
		const installed = async () => (await extensions(w.harness)).some(({ name }) => name === Waits.name);
		await eventually(installed, (has) => has);
		world!.disconnect();
		await until(world!.pair!.here.state, (state) => state.kind === "loading", within("the pair loading", context));
		assert.equal(await installed(), true, "kept while only loading");
		const since = performance.now();
		await eventually(installed, (has) => !has);
		assert.ok(performance.now() - since >= LOADING_MS - 100, "withdrawn at the bound, not before");
	});

	it("withdraws at once when a reference of the pair is denied, the bound not waited for", async () => {
		const w = await loadingWorld();
		const installed = async () => (await extensions(w.harness)).some(({ name }) => name === Waits.name);
		await eventually(installed, (has) => has);
		const party = { kind: "agent", session: world!.session } as const;
		await world!.sessions!.n.things.unsetRole({ workspace: world!.session, party }, context);
		await until(
			world!.pair!.here.state,
			(state) => state.kind !== "live" && state.kind !== "loading",
			within("the workspace denied", context),
		);
		const since = performance.now();
		await eventually(installed, (has) => !has);
		assert.ok(performance.now() - since < LOADING_MS, "not held for the loading bound");
	});

	it("keeps the last give when its part asks again during the loading grace, and gives it again once live (Astra recheck R3)", async () => {
		const Live = testNames.thing("r3-live", { version: 1, ticks: {}, input: obj({}) });
		let refresh!: () => void;
		const calls: string[] = [];
		const run = defineTool({
			name: "r3_run",
			direct: true,
			description: "Runs.",
			parameters: obj({}),
			execute: async () => ({ output: [] }),
		});
		world = await harnessWorld(context, {
			holding: holdingOf({}),
			settings: SETTINGS,
			facets: [
				partFacet("test.r3-live", Live, (_things, objects) => {
					const state = objects.here.state.value.kind;
					calls.push(state);
					return {
						tools: state === "live" ? [run] : [],
						again: (asked) => {
							refresh = asked;
							return () => {};
						},
					};
				}),
			],
		});
		const harness = await world.harness(context);
		const has = async () =>
			(await extensions(harness))
				.find(({ name }) => name === Live.name)
				?.tools?.some(({ name }) => name === "r3_run") === true;
		await eventually(has, (given) => given);
		world.disconnect();
		await until(world.pair!.here.state, (state) => state.kind === "loading", within("the pair loading", context));
		refresh();
		const during = await has();
		world.reconnect();
		await until(world.pair!.here.state, (state) => state.kind === "live", within("here live", context));
		await until(world.pair!.agent.state, (state) => state.kind === "live", within("the agent live", context));
		await eventually(
			() => calls.length,
			(count) => count >= 2,
		);
		assert.deepEqual({ calls, during, after: await has() }, { calls: ["live", "live"], during: true, after: true });
	});
});

describe("the main conversation (the settings' `main`)", () => {
	it("is the one the settings name: a send without a conversation and the session's location follow it", async () => {
		const location = { machine: ids.thing("this-device", Machine), folder: ids.folder("/work") };
		const settings = { ...SETTINGS, location };
		world = await harnessWorld(context, { settings, holding: holdingOf({}) });
		const harness = await world.harness(context);
		// A branch of the session's tree made main, as a switch will: A's `main` reaches the worker in its settings.
		const branch = await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		const moved = conversationKey(branch.id);
		world.settle({ ...settings, main: moved });
		await until(
			harness.locations,
			(at) => at[moved] !== undefined && at[ROOT_CONVERSATION] === undefined,
			within("the session's location on the moved main", context),
		);
		const id = await harness.submit(undefined, { text: "to main", requestId: "r-main", author: SENDER }, context);
		const record = await harness.durable.commit((tx) => tx.submission(id), context);
		assert.equal(record?.conversationId, branch.id, "a send without a conversation goes to main");
	});
});
