// `SessionControl` on a session's worker (`session-control.ts`; target §6, "Inputs from server code"): only the server
// is admitted. Its calls act on the main conversation the settings name when none is named, and are refused once the
// session's work ended, touching no closed Durable. `send`: the server's input is placed through the harness's one way
// to start work, its author's sender block first and its text after it, as its own entry kind with the author beside
// the plugin's data, which readers take apart again; never as a kind the transcript draws itself. `answer`: the newest
// entry by default, the final answers among more entries oldest first, whether a run works, neither a turn that called
// tools nor thinking alone an answer, each answer with the author of the input it followed (also one older than the
// entries read; none after Durable's own user input or a request's settlement notice), the run and the entries read
// together (also at a run's last step), a key of no conversation refused. `stop`: an idle conversation left as it is,
// nothing counted; a run is stopped as a person's Stop stops it (counted), withdrawing other sessions' agents' queued
// messages and keeping a plugin's news; on a worker whose parts are not ready yet, no other conversation's work runs
// before its tools are there; a person's Stop the same (the wait is `stop.ts`'s, shared by every Stop: pinned here
// beside the world that makes a cold worker), and a person's Stop cancelled as that wait ends starts nothing.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import type { EntryRecord } from "@earendil-works/pi-durable";
import {
	bool,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	obj,
	type PiRoamPrincipal,
	plugin,
	type RequestId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import {
	conversationKey,
	drawnInput,
	INPUT_ENTRY,
	type InputAuthor,
	inputAuthor,
} from "@earendil-works/pi-roam/v1/harness";
import { ids, refused } from "@earendil-works/pi-roam/v1/testing";
import {
	defineExtension,
	defineSignal,
	fauxAssistantMessage,
	fauxThinking,
	fauxToolCall,
	GenerationTask,
	hook,
	InboxDoc,
	LiveDoc,
	ROOT_CONVERSATION_ID,
	ToolTask,
} from "@earendil-works/pi-roam/v1/worker";
import { defineTool, HarnessPlugins, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	FAUX,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	partFacet,
	SENDER,
	SETTINGS,
} from "../../../test/harness-world.ts";
import { eventually } from "../../../test/until.ts";
import { type ControlAnswer, SessionControl } from "../contract.ts";
import { placeRequestDelivery } from "../request-delivery.ts";
import { serveSessionControl } from "../session-control.ts";
import { StopsDoc, stopConversation } from "../stop.ts";

/** The sessions plugin's worker facet as far as this file tests it: `SessionControl` alone. */
const CONTROL = { name: "pi.sessions", facet: defineFacet((host) => serveSessionControl(host)) };

/** The server, the only caller `SessionControl` admits. */
const SERVER: PiRoamPrincipal = { kind: "server" };

/** A CI plugin's webhook speaking for no person. */
const CI: InputAuthor = { kind: "plugin", plugin: ids.plugin("acme.ci"), name: "CI" };

/** The agent's model provider, held. */
const MODELS = holdingOf({ [ModelProviderKind.name]: [PROVIDER] });

let world: HarnessWorld;

beforeEach(async () => {
	world = await harnessWorld(context, { facets: [CONTROL], holding: MODELS, settings: SETTINGS });
});

afterEach(() => world.close(context));

/** The session's `SessionControl`, held in `ctx`. */
const holdControl = (ctx: Ctx<PiRoamPrincipal>) => ctx.get(SessionControl, { session: world.session });

/** Runs `fn` with the session's `SessionControl` held as `principal` (the server unless given). */
function controlling<T>(
	fn: (control: Awaited<ReturnType<typeof holdControl>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	principal: PiRoamPrincipal = SERVER,
): Promise<T> {
	return world.host.root(async (ctx) => fn(await holdControl(ctx), ctx), context, { principal });
}

/** The main conversation's entries of kind `kind`, oldest first. */
async function entriesOf(harness: OpenHarness, kind: string): Promise<readonly EntryRecord[]> {
	const root = await harness.durable.root(context);
	return (await root.entries({ order: "ascending" }, 100, undefined, context)).items.filter((e) => e.kind === kind);
}

/** Sends `texts` one after another by CI, each answered before the next. */
async function sendAll(harness: OpenHarness, texts: readonly string[]): Promise<void> {
	await controlling(async (control, ctx) => {
		for (const [at, text] of texts.entries()) {
			await control.send({ text, author: CI, requestId: `r${at}` }, ctx);
			await harness.durable.waitForIdle(ctx);
		}
	});
}

/** The model's next answer waits for the returned gate's `resolve`. */
function gatedAnswer(text: string): PromiseWithResolvers<void> {
	const gate = Promise.withResolvers<void>();
	FAUX.setResponses([
		async () => {
			await gate.promise;
			return fauxAssistantMessage(text);
		},
	]);
	return gate;
}

/** Waits until conversation `id` (the main one unless given) has a run under way. */
async function running(harness: OpenHarness, id = ROOT_CONVERSATION_ID): Promise<void> {
	await eventually(
		() => harness.durable.snapshot(LiveDoc, id, context),
		(live) => live?.run !== undefined,
	);
}

/** How many times Pi Roam stopped the main conversation (`StopsDoc`). */
async function stops(harness: OpenHarness): Promise<number> {
	return (await harness.durable.snapshot(StopsDoc, ROOT_CONVERSATION_ID, context))?.count ?? 0;
}

describe("SessionControl's admission", () => {
	it("admits the server only: a person or the session's worker is refused", async () => {
		const session = world.session;
		const send = (principal: PiRoamPrincipal) =>
			controlling((control, ctx) => control.send({ text: "hi", author: SENDER, requestId: "r" }, ctx), principal);
		await refused(send({ kind: "person", person: SENDER.person, name: SENDER.name }));
		await refused(send({ kind: "worker", session }));
	});
});

describe("the conversation acted on", () => {
	it("is the main one the settings name when none is named, not the root", async () => {
		const harness = await world.harness(context);
		const other = await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		world.settle({ ...SETTINGS, main: conversationKey(other.id) });
		FAUX.setResponses([fauxAssistantMessage("from the other")]);
		await controlling(async (control, ctx) => {
			await control.send({ text: "hi", author: CI, requestId: "m" }, ctx);
			await other.waitForIdle(context);
			assert.deepEqual(
				(await control.answer({}, ctx)).answers.map(({ text }) => text),
				["from the other"],
			);
		});
		const root = await harness.durable.root(context);
		assert.equal(
			(await root.entries({ order: "ascending" }, 20, undefined, context)).items.length,
			0,
			"root untouched",
		);
	});
});

describe("after the session's work ended", () => {
	it("refuses answers and Stops without touching the closed Durable", async (t: TestContext) => {
		await controlling(async (control, ctx) => {
			const harness = await world.harness(ctx);
			world.settle({ ...SETTINGS, ended: true });
			await eventually(
				() => world.closes(),
				(count) => count === 1,
			);
			assert.ok(harness.closing, "the harness closes");
			const lookup = t.mock.method(harness.durable, "conversation");
			for (const call of [
				control.answer({}, ctx),
				control.stop({}, ctx),
				control.answer({ conversation: SETTINGS.main }, ctx),
				control.stop({ conversation: SETTINGS.main }, ctx),
			])
				await refused(call, "forbidden");
			assert.equal(lookup.mock.callCount(), 0, "no conversation looked up on the closed harness");
		});
	});
});

describe("send", () => {
	it("is placed through the harness: the author's sender block, then the text, as its own entry with the author beside its data", async () => {
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("seen")]);
		await controlling((control, ctx) =>
			control.send(
				{
					text: "CI passed: https://ci.example/1",
					author: CI,
					entry: { kind: "acme.ci.run", data: { status: "passed" } },
					requestId: "run-1",
				},
				ctx,
			),
		);
		const [entry] = await eventually(
			() => entriesOf(harness, "acme.ci.run"),
			(found) => found.length === 1,
		);
		assert.deepEqual(
			entry?.data,
			{ harness: "drawn", author: CI, drawn: { status: "passed" } },
			"the harness's mark, the author beside the plugin's data",
		);
		assert.deepEqual(
			(entry?.model?.[0] as { content?: unknown } | undefined)?.content,
			[
				{ type: "text", text: '<sender kind="plugin" plugin="acme.ci" name="CI"/>' },
				{ type: "text", text: "CI passed: https://ci.example/1" },
			],
			"the model reads the plugin's sender block, then the text",
		);
		assert.deepEqual(drawnInput(entry), { author: CI, data: { status: "passed" } }, "readers take it apart");
		assert.deepEqual(inputAuthor(entry), CI);
		// An answer follows: the input started a run, as a person's message does.
		await eventually(
			() => entriesOf(harness, "pi.assistant"),
			(answers) => answers.length === 1,
		);
	});

	it("never places an input as a kind the transcript draws itself", async () => {
		await world.harness(context);
		await controlling((control, ctx) =>
			refused(
				control.send({ text: "x", author: CI, requestId: "r", entry: { kind: INPUT_ENTRY, data: {} } }, ctx),
				"invalid",
			),
		);
	});
});

describe("answer", () => {
	it("reads the newest entry by default", async () => {
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("first answer"), fauxAssistantMessage("second answer")]);
		await sendAll(harness, ["one", "two"]);
		await controlling(async (control, ctx) => {
			assert.deepEqual(
				(await control.answer({}, ctx)).answers.map(({ text }) => text),
				["second answer"],
			);
		});
	});

	it("gives the final answers among more entries, oldest first; an input is none", async () => {
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("first answer"), fauxAssistantMessage("second answer")]);
		await sendAll(harness, ["one", "two"]);
		await controlling(async (control, ctx) => {
			assert.deepEqual(
				(await control.answer({ entries: 20 }, ctx)).answers.map(({ text }) => text),
				["first answer", "second answer"],
			);
		});
	});

	it("gives each answer with the author of the input it followed", async () => {
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("to CI"), fauxAssistantMessage("to the peer")]);
		const peer: InputAuthor = { kind: "agent", session: ids.session("peer"), name: "Peer" };
		await controlling(async (control, ctx) => {
			await control.send({ text: "one", author: CI, requestId: "r1" }, ctx);
			await harness.durable.waitForIdle(ctx);
			await control.send({ text: "two", author: peer, requestId: "r2" }, ctx);
			await harness.durable.waitForIdle(ctx);
			assert.deepEqual(
				(await control.answer({ entries: 20 }, ctx)).answers.map(({ text, author }) => [text, author]),
				[
					["to CI", CI],
					["to the peer", peer],
				],
			);
		});
	});

	it("finds the author of an answer whose input is older than the entries read, through many entries", async () => {
		const harness = await world.harness(context);
		// One input, then more tool rounds than a step of the walk back reads, then the answer.
		const rounds = 60;
		FAUX.setResponses([
			...Array.from({ length: rounds }, () =>
				fauxAssistantMessage([fauxToolCall("nothing_here", {})], { stopReason: "toolUse" }),
			),
			fauxAssistantMessage("after many rounds"),
		]);
		await sendAll(harness, ["one"]);
		await controlling(async (control, ctx) => {
			const { answers } = await control.answer({}, ctx);
			assert.deepEqual(
				answers.map(({ text, author }) => [text, author]),
				[["after many rounds", CI]],
			);
		});
	});

	it("names no author for an answer that followed Durable's own user input, never one older than it", async () => {
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("to CI"), fauxAssistantMessage("to nobody named")]);
		await sendAll(harness, ["one"]);
		// An input with no harness author (Durable's `pi.user`): the next answer follows it, not CI's before it.
		const root = await harness.durable.root(context);
		await root.submit({ type: "input", content: "internal" }, context);
		await harness.durable.waitForIdle(context);
		await controlling(async (control, ctx) => {
			for (const entries of [1, 20]) {
				const newest = (await control.answer({ entries }, ctx)).answers.at(-1);
				assert.deepEqual([newest?.text, newest?.author], ["to nobody named", null], `reading ${entries} entries`);
			}
		});
	});

	it("names no author for an answer that followed a request's settlement notice, never the peer before it", async () => {
		const harness = await world.harness(context);
		const peer: InputAuthor = { kind: "agent", session: ids.session("peer"), name: "Peer" };
		FAUX.setResponses([fauxAssistantMessage("to the peer"), fauxAssistantMessage("after the notice")]);
		await controlling(async (control, ctx) => {
			await control.send({ text: "status?", author: peer, requestId: "p" }, ctx);
			await harness.durable.waitForIdle(ctx);
		});
		const notice = {
			kind: "notice",
			request: "role-1" as RequestId,
			conversation: SETTINGS.main,
			status: "resolved",
		} as const;
		await placeRequestDelivery(harness, notice, () => false, context);
		await harness.durable.waitForIdle(context);
		await controlling(async (control, ctx) => {
			const { answers } = await control.answer({ entries: 20 }, ctx);
			assert.deepEqual(
				answers.map(({ text, author }) => [text, author]),
				[
					["to the peer", peer],
					["after the notice", null],
				],
			);
		});
	});

	it("counts neither a turn that called tools nor a message of thinking alone as an answer", async () => {
		const harness = await world.harness(context);
		FAUX.setResponses([
			fauxAssistantMessage([fauxThinking("let me look"), fauxToolCall("nothing_here", {})], {
				stopReason: "toolUse",
			}),
			fauxAssistantMessage("found it"),
			fauxAssistantMessage([fauxThinking("only thinking")]),
		]);
		await sendAll(harness, ["one", "two"]);
		await controlling(async (control, ctx) => {
			assert.deepEqual(
				(await control.answer({ entries: 20 }, ctx)).answers.map(({ text }) => text),
				["found it"],
			);
			assert.deepEqual((await control.answer({}, ctx)).answers, [], "the newest entry is thinking alone");
		});
	});

	it("says idle once the run answered, working with no answer while a run waits for its model", async () => {
		const harness = await world.harness(context);
		FAUX.setResponses([fauxAssistantMessage("done")]);
		await sendAll(harness, ["one"]);
		await controlling(async (control, ctx) => {
			assert.equal((await control.answer({}, ctx)).state, "idle");
		});
		const gate = gatedAnswer("late");
		await controlling(async (control, ctx) => {
			await control.send({ text: "go", author: CI, requestId: "w" }, ctx);
			await running(harness);
			assert.deepEqual(await control.answer({}, ctx), { state: "working", answers: [] });
		});
		gate.resolve();
		await harness.durable.waitForIdle(context);
	});

	it("refuses a key of no conversation", async () => {
		await world.harness(context);
		await controlling((control, ctx) =>
			refused(control.answer({ conversation: ids.conversation("99") }, ctx), "invalid"),
		);
	});
});

describe("stop", () => {
	it("leaves an idle conversation as it is: not stopped, nothing counted", async () => {
		const harness = await world.harness(context);
		await controlling(async (control, ctx) => {
			assert.deepEqual(await control.stop({}, ctx), { stopped: false });
		});
		assert.equal(await stops(harness), 0);
	});

	it("stops a run as a person's Stop does: stopped, counted, never a failure", async () => {
		const harness = await world.harness(context);
		const gate = gatedAnswer("late");
		await controlling(async (control, ctx) => {
			await control.send({ text: "go", author: CI, requestId: "s" }, ctx);
			await running(harness);
			const stopping = control.stop({}, ctx);
			// The run waits for the model, which hears no abort here: it answers, and the stop completes.
			gate.resolve();
			assert.deepEqual(await stopping, { stopped: true });
		});
		assert.equal(await stops(harness), 1, "counted as a person's Stop is");
		const live = await harness.durable.snapshot(LiveDoc, ROOT_CONVERSATION_ID, context);
		assert.equal(live?.runFailure?.reason, "aborted", "stopped, never a failure");
	});

	it("withdraws other sessions' agents' queued messages and keeps a plugin's news: a peer can send again", async () => {
		const harness = await world.harness(context);
		const gate = gatedAnswer("late");
		const peer: InputAuthor = { kind: "agent", session: ids.session("peer"), name: "Peer" };
		await controlling(async (control, ctx) => {
			await control.send({ text: "go", author: CI, requestId: "g" }, ctx);
			await running(harness);
			await control.send({ text: "status?", author: peer, requestId: "p" }, ctx);
			await control.send({ text: "news", author: CI, requestId: "n" }, ctx);
			const stopping = control.stop({}, ctx);
			// The abort's commit took the peer's message out of the queue and left the news; then the model answers.
			await eventually(
				() => harness.durable.snapshot(InboxDoc, ROOT_CONVERSATION_ID, context),
				(inbox) => inbox?.items.length === 1,
			);
			FAUX.setResponses([fauxAssistantMessage("after the stop")]);
			gate.resolve();
			assert.deepEqual(await stopping, { stopped: true });
		});
		await harness.durable.waitForIdle(context);
		// A kept input waits in the queue for the next run.
		const queued = (await harness.durable.snapshot(InboxDoc, ROOT_CONVERSATION_ID, context))?.items ?? [];
		assert.deepEqual(
			queued.map((item) => (item.mode === "write" ? "write" : inputAuthor(item.entry)?.kind)),
			["plugin"],
			"the news kept, the peer's message gone",
		);
		const said = (await entriesOf(harness, INPUT_ENTRY)).map((entry) => inputAuthor(entry)?.kind);
		assert.deepEqual(said, ["plugin"], "only the go placed");
	});

	it("on a worker whose parts aren't ready, runs no other conversation's work before its tools are there", (t) =>
		coldWorkerStop(t, async (_opened, control, ctx) => {
			assert.deepEqual(await control.stop({}, ctx), { stopped: true });
		}));

	it("waits for the parts for a person's Stop too (`stopConversation`)", (t) =>
		coldWorkerStop(t, (opened, _control, ctx) => stopConversation(opened, SETTINGS.main, ctx)));

	// The caller goes away just as the wait for the parts ends: the Stop must not go on in the background.
	it("a person's Stop cancelled as the wait for the parts ends starts nothing", async (t: TestContext) => {
		const harness = await world.harness(context);
		const durable = harness.durable;
		const call = withCancel(context);
		const gate = gatedAnswer("done");
		await harness.submit(SETTINGS.main, { author: SENDER, text: "start", requestId: "r" }, context);
		await running(harness);
		const ready = harness.ready.bind(harness);
		const commits = t.mock.method(durable, "commit");
		let atCancellation = -1;
		t.mock.method(harness, "ready", (ctx: typeof context) => {
			const wait = ready(ctx);
			// Registered on the real wait first: the caller goes away after it ends, before the Stop goes on.
			void wait.then(() => {
				atCancellation = commits.mock.callCount();
				call.cancel();
			});
			return wait;
		});
		try {
			await assert.rejects(stopConversation(harness, SETTINGS.main, call.context));
			assert.notEqual(atCancellation, -1, "cancelled as the wait ended");
		} finally {
			gate.resolve();
		}
		await durable.waitForIdle(context);
		assert.equal(commits.mock.callCount() - atCancellation, 0, "no commit after the cancellation");
		assert.equal(await stops(harness), 0);
		const live = await durable.snapshot(LiveDoc, ROOT_CONVERSATION_ID, context);
		assert.equal(live?.runFailure, undefined, "the model answered");
	});
});

/**
 * Two conversations parked in a tool's gate when their worker stops; the next worker opens on the store without its
 * holding (the tool not installed yet), the other conversation's gate answered (runnable, nothing scheduled yet), and
 * `stop` stops the main one. The other conversation's tool must run once, after the holding came: never before it.
 */
async function coldWorkerStop(
	t: TestContext,
	stop: (
		opened: OpenHarness,
		control: Awaited<ReturnType<typeof holdControl>>,
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<unknown>,
): Promise<void> {
	const Desk = plugin("test").thing("desk", { version: 1, ticks: {}, input: obj({}) });
	const Decision = defineSignal({ name: "test.decision", version: 1, schema: bool() });
	let ran = 0;
	const desk = partFacet("test.desk", Desk, () => ({
		tools: [
			defineTool({
				name: "desk",
				direct: true,
				description: "The desk.",
				parameters: obj({}),
				execute: async () => {
					ran++;
					return { output: [{ type: "text", text: "DESK OK" }] };
				},
			}),
		],
		hooks: [
			hook(ToolTask, {
				beforeTool: async (call, api, ctx) => {
					if (call.name !== "desk") return undefined;
					const decision = await api.readSignal(Decision, "rq", ctx);
					return decision === undefined ? { sleep: { signals: [Decision.key("rq")] } } : undefined;
				},
			}),
		],
	}));
	const facets = [CONTROL, desk];
	const holding = holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Desk.name]: [PROVIDER] });
	await world.close(context);
	world = await harnessWorld(context, { settings: SETTINGS, holding, facets });
	const first = world;
	const harness = await first.harness(context);
	await harness.ready(context);
	const other = await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
	FAUX.setResponses([
		fauxAssistantMessage([fauxToolCall("desk", {})], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxToolCall("desk", {})], { stopReason: "toolUse" }),
		fauxAssistantMessage("done"),
	]);
	// Both runs park in the desk's gate when the worker goes away.
	for (const id of [ROOT_CONVERSATION_ID, other.id]) {
		await harness.submit(conversationKey(id), { author: SENDER, text: "go", requestId: `r-${id}` }, context);
		await eventually(
			async () => (await harness.durable.snapshot(LiveDoc, id, context))?.tools?.[0],
			(slot) => slot?.status === "sleeping",
		);
	}
	const task = (await harness.durable.snapshot(LiveDoc, other.id, context))!.tools![0]!.taskId!;
	await first.stop(context);
	world = await harnessWorld(context, {
		settings: SETTINGS,
		server: first.server,
		session: first.session,
		at: first.path,
		facets,
	});
	try {
		const opened = await world.harness(context);
		const durable = opened.durable;
		assert.equal(await durable.commit((tx) => tx.signal(task, Decision, "rq", true), context), "delivered");
		assert.equal((await durable.inspect(context)).scheduling, "paused");
		// Told when the Stop waits for the parts, without changing what the wait does.
		const waiting = Promise.withResolvers<void>();
		const ready = opened.ready.bind(opened);
		t.mock.method(opened, "ready", (ctx: typeof context) => {
			waiting.resolve();
			return ready(ctx);
		});
		await controlling(async (control, ctx) => {
			const stopping = stop(opened, control, ctx);
			await Promise.race([waiting.promise, stopping]);
			// An abort before the parts were ready started the scheduler: the other task sees what is installed now.
			if ((await durable.inspect(ctx)).scheduling === "running")
				await eventually(
					() => durable.getTask(task, ctx),
					(record) => record?.state.status === "terminal",
				);
			world.hold(holding);
			await stopping;
			await durable.waitForIdle(ctx);
			assert.equal(ran, 1, "the other conversation's tool ran once it was there");
		});
	} finally {
		await world.close(context);
		world = first;
	}
}

/**
 * A world whose generations call `at` as they return their answer (`when`: Durable's `afterResponse` or `onYield`),
 * without holding up the final commit; the answer and the run's end commit together. Its harness, open.
 */
async function atAnswerBoundary(when: "afterResponse" | "onYield", at: () => void): Promise<OpenHarness> {
	const facet = defineFacet((host, self) => {
		serveSessionControl(host);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: "test.finish",
				hooks: [
					hook(GenerationTask, {
						afterResponse: () => {
							if (when === "afterResponse") at();
						},
						onYield: () => {
							if (when === "onYield") at();
							return undefined;
						},
					}),
				],
			}),
		]);
	});
	await world.close(context);
	world = await harnessWorld(context, {
		facets: [{ name: "pi.sessions", facet }],
		holding: MODELS,
		settings: SETTINGS,
	});
	FAUX.setResponses([fauxAssistantMessage("done")]);
	return world.harness(context);
}

for (const when of ["afterResponse", "onYield"] as const) {
	describe(`at a run's last step (${when})`, () => {
		it("answer reads the run and its final entry together", async () => {
			let read = () => {};
			const harness = await atAnswerBoundary(when, () => read());
			await controlling(async (control, ctx) => {
				const result = Promise.withResolvers<ControlAnswer>();
				read = () => {
					void control.answer({ conversation: SETTINGS.main }, ctx).then(result.resolve, result.reject);
				};
				await control.send({ text: "one", author: SENDER, requestId: "r" }, ctx);
				const answer = await result.promise;
				await harness.durable.waitForIdle(ctx);
				const words = answer.answers.map(({ text }) => text);
				assert.deepEqual(
					{ state: answer.state, words },
					answer.state === "working" ? { state: "working", words: [] } : { state: "idle", words: ["done"] },
				);
			});
		});
	});
}
