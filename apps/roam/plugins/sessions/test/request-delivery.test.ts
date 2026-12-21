// Request delivery on Durable: readiness, archive, retries, placement and exact destinations.
// roam-test: heavy

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	awaitWithContext,
	BACKGROUND_CONTEXT as background,
	type Context,
	type Ctx,
	defineFacet,
	type JsonObject,
	NO_TIME,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	RequestInbox,
	type RequestView,
	type SessionId,
	type SessionRequestDelivery,
	type SessionRequestDeliveryResult,
	SessionRequests,
	SessionRequestWrites,
	sessionOf,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeWorkspace, ServerRuntime, SessionDeliveries, Things } from "@earendil-works/pi-roam/v1/server";
import {
	callAnswer,
	ids,
	owner,
	person,
	ROOT_CONVERSATION,
	refused,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	AskElevation,
	type Conversation,
	type ConversationView,
	createModels,
	createRegistry,
	defineExtension,
	defineTask,
	type EntryRecord,
	fauxAssistantMessage,
	Harness,
	MemoryStorage,
	type SubmissionRecord,
	ThingRequest,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { FAUX, harnessWorld, holdingOf, ModelProviderKind, PROVIDER, SETTINGS } from "../../../test/harness-world.ts";
import { agentThingOf } from "../../../test/sessions-server.ts";
import { eventually } from "../../../test/until.ts";
import { AgentConversation, AgentKind, SessionWorkspace } from "../contract.ts";
import { RequestDeliveries } from "../own.ts";
import { placeRequestDelivery, serveRequestDeliveries } from "../request-delivery.ts";
import { stopConversation } from "../stop.ts";
import { AgentStore } from "../store.ts";

const SESSION = ids.session("asking-session");
const REQUEST = "question-1" as RequestId;
const TOOL_CALL = "the-exact-tool-call";
const CARD = "pi.things.request";
const REPLY = "pi.things.reply";
const NOTICE = "pi.things.request-status";
const REQUEST_RAISE_PROBE = fileURLToPath(new URL("../../../test/plugins/request-raise-probe/", import.meta.url));

/** A model answer whose code-mode script spawns a subagent with `args` (the subagent tools are behind code mode). */
const spawnCall = (args: JsonObject) =>
	callAnswer("codemode", { code: `return await tools.pi__subagents__tools__spawn(${JSON.stringify(args)});` });

const open = (durable: Harness) => ({ durable, ready: async () => {}, closing: false });
const live = () => false;

async function entries(conversation: Conversation, context: Context) {
	return (await conversation.entries({ order: "ascending" }, 100, undefined, context)).items;
}

function gatedModelFailure() {
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	return {
		entered: entered.promise,
		release: release.resolve,
		respond: async () => {
			entered.resolve();
			await release.promise;
			return fauxAssistantMessage("", { stopReason: "error", errorMessage: "401 invalid api key" });
		},
	};
}

it("a legacy Question card waits for readiness and refuses a newly archived conversation without resuming work", async (test) => {
	const context = withAbortSignal(test.signal, background);
	const pending = defineTask<null, { phase: "run" }, null>({
		name: "test.unrelated-request-delivery-task",
		version: 1,
		initial: () => ({ phase: "run" }),
		phases: {
			run: (_task, runtime, ctx) =>
				runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), ctx),
		},
		abort: (_task, runtime, ctx) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
	});
	const registry = createRegistry();
	registry.install(defineExtension({ name: "test.request-delivery", tasks: [pending] }));
	const durable = await Harness.open(new MemoryStorage(), { models: createModels(), registry }, context);
	test.after(() => durable.close(background));
	const other = await durable.root(context);
	const task = await other.commit(
		(tx) => tx.createTask(pending, null, { ownership: { kind: "conversation" } }),
		context,
	);
	const destination = await durable.createConversation({ ownership: { kind: "ownerless" } }, context);
	const raised = {
		kind: "raised",
		request: REQUEST,
		conversation: conversationKey(destination.id),
		toolCall: TOOL_CALL,
	} as const;
	const entered = Promise.withResolvers<"ready">();
	const release = Promise.withResolvers<void>();
	const worker = {
		...open(durable),
		ready: (ctx: Context) => {
			entered.resolve("ready");
			return awaitWithContext(release.promise, ctx);
		},
	};
	let archived = false;
	const isArchived = (key: ConversationKey) => key === raised.conversation && archived;
	const attempt = placeRequestDelivery(worker, raised, isArchived, context);
	assert.equal(await Promise.race([entered.promise, attempt]), "ready", "delivery waits for worker readiness");
	const beforeArchive = await durable.inspect(context);
	assert.equal(beforeArchive.scheduling, "paused");
	assert.equal(beforeArchive.tasks.find(({ record }) => record.id === task)?.state.kind, "pending");

	archived = true;
	release.resolve();
	assert.deepEqual(await attempt, { kind: "gone" });
	assert.equal((await durable.inspect(context)).scheduling, "paused", "refusal does not resume unrelated work");
	assert.deepEqual(await entries(destination, context), []);

	archived = false;
	const receipt = await placeRequestDelivery(worker, raised, isArchived, context);
	const [card] = await entries(destination, context);
	assert.ok(card);
	assert.deepEqual(receipt, { kind: "delivered", entry: String(card.id) });
	assert.equal(card.kind, CARD);
	assert.deepEqual(card.data, { request: REQUEST, toolCall: TOOL_CALL });
	assert.equal(card.model, undefined);
	const saved = await destination.commit(
		async (tx) => ({
			legacy: await tx.submissionByRequest(destination.id, `raised:${REQUEST}`),
			generic: await tx.submissionByRequest(destination.id, `card:${REQUEST}`),
		}),
		context,
	);
	assert.equal(saved.legacy?.entry, card.id);
	assert.equal(saved.generic, undefined);
	archived = true;
	assert.deepEqual(await placeRequestDelivery(worker, raised, isArchived, context), receipt);
	assert.deepEqual(await entries(destination, context), [card]);
});

it("places a wake as a signal to its task, no entry: gone for a task that isn't there or an id out of range", async (test) => {
	const context = withAbortSignal(test.signal, background);
	const fixture = await conversationStandIn(SESSION, context);
	test.after(() => fixture.close(background));
	const worker = open(fixture.harness);
	const main = await worker.durable.root(context);
	const wake = {
		kind: "wake",
		request: REQUEST,
		conversation: conversationKey(main.id),
		task: "987654",
		status: "resolved",
		result: { allow: true },
	} as const;
	// No such task (the call ended and its task is gone): nothing takes it.
	assert.deepEqual(await placeRequestDelivery(worker, wake, live, context), { kind: "gone" });
	// Decimal text past a safe integer: never rounded to another task.
	assert.deepEqual(await placeRequestDelivery(worker, { ...wake, task: "9007199254740993" }, live, context), {
		kind: "gone",
	});
	const placed = (await entries(main, context)).map((entry) => entry.kind);
	assert.ok(!placed.includes(NOTICE) && !placed.includes(REPLY), "a wake places no entry");
});

it(
	"keeps reset ordering and distinguishes an archive-withdrawn reply from a stored entry",
	{ timeout: 10_000 },
	async (test) => {
		const context = withAbortSignal(test.signal, background);
		const fixture = await conversationStandIn(SESSION, context);
		test.after(() => fixture.close(background));
		const worker = open(fixture.harness);
		const main = await worker.durable.root(context);
		const origin = { request: REQUEST, conversation: conversationKey(main.id), toolCall: TOOL_CALL };
		const raised = { kind: "raised", ...origin } as const;
		const settled = { kind: "settled", ...origin, status: "declined", answer: { text: "private sentinel" } } as const;
		const archived = { ...settled, request: "archived-question" as RequestId };

		await fixture.probe.busy({ on: true }, context);
		await main.reset(undefined, context);
		const cardQueued = queued(worker.durable, `raised:${REQUEST}`, context);
		const replyQueued = queued(worker.durable, `settled:${REQUEST}`, context);

		const card = placeRequestDelivery(worker, raised, live, context);
		void card.catch(() => {});
		const cardRecord = await cardQueued;
		assert.equal(cardRecord.entry, undefined);
		assert.ok(!(await entries(main, context)).some((entry) => entry.kind === CARD));

		const reply = placeRequestDelivery(worker, settled, live, context);
		void reply.catch(() => {});
		await replyQueued;

		const archivedQueued = queued(worker.durable, `settled:${archived.request}`, context);
		const discarded = placeRequestDelivery(worker, archived, live, context);
		void discarded.catch(() => {});
		// An archive withdraws even the inputs that an ordinary Stop keeps.
		assert.equal(await worker.durable.abortSubmission((await archivedQueued).id, context, main.id), "aborted");
		assert.deepEqual(await discarded, { kind: "gone" });
		assert.deepEqual(await placeRequestDelivery(worker, archived, live, context), { kind: "gone" });

		await fixture.probe.busy({ on: false }, context);
		await main.submit({ type: "continue" }, context);
		const [cardReceipt, replyReceipt] = await Promise.all([card, reply]);
		const durableEntries = (await entries(main, context)).filter((entry) =>
			["pi.reset", CARD, REPLY].includes(entry.kind),
		);
		assert.deepEqual(
			durableEntries.map((entry) => entry.kind),
			["pi.reset", CARD, REPLY],
		);
		assert.deepEqual(cardReceipt, { kind: "delivered", entry: String(durableEntries[1]?.id) });
		assert.deepEqual(replyReceipt, { kind: "delivered", entry: String(durableEntries[2]?.id) });
		assert.deepEqual(durableEntries[2]?.data, { request: REQUEST, toolCall: TOOL_CALL, status: "declined" });
		assert.deepEqual(await placeRequestDelivery(worker, { ...raised, conversation: "9000" }, live, context), {
			kind: "gone",
		});
	},
);

it(
	"places a reply after model failure and leaves a reply queued when Pi Roam stopped that failed run",
	{ timeout: 15_000 },
	async (test) => {
		const context = withAbortSignal(test.signal, background);
		const world = await harnessWorld(context, {
			settings: SETTINGS,
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			facets: [{ name: "pi.sessions", facet: defineFacet(serveRequestDeliveries) }],
		});
		const failed = gatedModelFailure();
		const stoppedFailure = gatedModelFailure();
		const finishRecovery = Promise.withResolvers<void>();
		test.after(async () => {
			failed.release();
			stoppedFailure.release();
			finishRecovery.resolve();
			await world.close(background);
		});
		const worker = await world.harness(context);
		await worker.ready(context);
		const main = await worker.durable.root(context);
		const conversation = conversationKey(main.id);
		const resumed = Promise.withResolvers<void>();
		FAUX.setResponses([
			failed.respond,
			async () => {
				resumed.resolve();
				await finishRecovery.promise;
				return fauxAssistantMessage("Reply received.");
			},
		]);
		const initial = await main.submit({ type: "input", content: "Start the run that will fail." }, context);
		await awaitWithContext(failed.entered, context);
		const settled = {
			kind: "settled",
			request: REQUEST,
			conversation,
			toolCall: TOOL_CALL,
			status: "resolved",
			answer: { text: "Tuesday" },
		} as const;
		const deliver = (principal: PiRoamPrincipal) =>
			world.host.root(
				async (root) => (await root.get(RequestDeliveries, { session: world.session })).deliver(settled, root),
				context,
				{ principal },
			);
		await refused(deliver({ kind: "worker", session: world.session }));
		await refused(deliver({ kind: "person", person: ids.person("reader"), name: "Reader" }));
		const waiting = queued(worker.durable, `settled:${REQUEST}`, context);
		const delivered = deliver({ kind: "server" });
		void delivered.catch(() => {});
		await waiting;
		failed.release();
		assert.equal((await initial.wait(context)).reason, "model_error");
		const receipt = await delivered;
		// The worker acknowledges placement while the resumed model call is still running.
		await awaitWithContext(resumed.promise, context);
		const replies = (await entries(main, context)).filter((entry) => entry.kind === REPLY);
		assert.equal(replies.length, 1);
		assert.deepEqual(receipt, { kind: "delivered", entry: String(replies[0]?.id) });
		finishRecovery.resolve();
		await main.waitForIdle(context);

		FAUX.setResponses([stoppedFailure.respond]);
		const stopped = await main.submit({ type: "input", content: "Start the run the person will stop." }, context);
		await awaitWithContext(stoppedFailure.entered, context);
		const second = { ...settled, request: "question-2" as RequestId };
		const queuedBeforeStop = queued(worker.durable, `settled:${second.request}`, context);
		const firstAttempt = new AbortController();
		const pending = placeRequestDelivery(worker, second, live, withAbortSignal(firstAttempt.signal, context));
		void pending.catch(() => {});
		const { id } = await queuedBeforeStop;
		// Lose the waiting call. A model failure then commits, and the person presses Stop while it is idle.
		firstAttempt.abort(new Error("call lost"));
		await assert.rejects(pending, /call lost/);
		stoppedFailure.release();
		assert.equal((await stopped.wait(context)).reason, "model_error");
		await stopConversation(worker, conversation, context);

		const inspecting = Promise.withResolvers<void>();
		const secondAttempt = new AbortController();
		const retried = placeRequestDelivery(
			worker,
			second,
			() => {
				inspecting.resolve();
				return false;
			},
			withAbortSignal(secondAttempt.signal, context),
		);
		void retried.catch(() => {});
		await awaitWithContext(inspecting.promise, context);
		// This read follows the recovery transaction that just reached its archive check on Durable's line.
		assert.equal((await worker.durable.commit((tx) => tx.submission(id), context))?.status, "queued");
		secondAttempt.abort(new Error("checked that Stop was kept"));
		await assert.rejects(retried, /Stop was kept/);
		assert.equal((await entries(main, context)).filter((entry) => entry.kind === REPLY).length, 1);
	},
);

it("stores withdrawn replies passively without waking the model", { timeout: 15_000 }, async (test) => {
	const context = withAbortSignal(test.signal, background);
	const world = await harnessWorld(context, {
		settings: SETTINGS,
		holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
		facets: [
			{
				name: "test.request-withdraw-policy",
				facet: defineFacet((_host, self) => self.contribute(HarnessSettings, { afterFailedRun: "withdraw" })),
			},
		],
	});
	const failed = gatedModelFailure();
	test.after(async () => {
		failed.release();
		await world.close(background);
	});
	const worker = await world.harness(context);
	await worker.ready(context);
	const main = await worker.durable.root(context);
	FAUX.setResponses([failed.respond, fauxAssistantMessage("The fallback should never wake another run.")]);
	const initial = await main.submit({ type: "input", content: "Start the run that will fail." }, context);
	await awaitWithContext(failed.entered, context);
	const modelCalls = FAUX.state.callCount;
	const settled = {
		kind: "settled",
		request: REQUEST,
		conversation: conversationKey(main.id),
		toolCall: TOOL_CALL,
		status: "resolved",
		answer: { text: "Tuesday" },
	} as const;
	const waiting = queued(worker.durable, `settled:${REQUEST}`, context);
	const delivered = placeRequestDelivery(worker, settled, live, context);
	void delivered.catch(() => {});
	const { id } = await waiting;
	failed.release();
	assert.equal((await initial.wait(context)).reason, "model_error");
	const withdrawn = await (await worker.durable.submission(id, context))!.status(context);
	assert.equal(withdrawn.reason, "run_failed");
	assert.equal(withdrawn.entry, undefined);
	const receipt = await delivered;
	assert.equal(receipt.kind, "delivered");
	assert.deepEqual(await placeRequestDelivery(worker, settled, () => true, context), receipt);
	await main.waitForIdle(context);
	assert.equal(FAUX.state.callCount, modelCalls);
	const replies = (await entries(main, context)).filter((entry) => entry.kind === REPLY);
	assert.equal(replies.length, 1);
	assert.deepEqual(replies[0]?.data, {
		request: REQUEST,
		status: "resolved",
		answer: { text: "Tuesday" },
		toolCall: TOOL_CALL,
	});
	assert.match(JSON.stringify(replies[0]?.model), /Tuesday/);
});

it("delivers a non-main agent's Question and retries both acknowledgements across worker restart", async (test) => {
	const context = withAbortSignal(test.signal, background);
	const server = await testServer({ idleMs: 60_000, plugins: [TEST_MODEL_PROVIDER] }, context);
	test.after(() => server.close(background));
	const by = await owner(server, context);
	const asOwner = <T>(use: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		server.host.root(use, context, { principal: by });
	const store = await thingsStore(server.host, context);
	const questionModel = await testModelProvider(
		server,
		{
			workspace: store.pi,
			by,
			name: "Question model",
			script: [
				callAnswer("codemode", {
					code: 'return await tools.pi__things__workspace__ask({ question: "When shall we meet?" });',
				}),
				"Question raised. Continuing.",
				"Reply received.",
			],
		},
		context,
	);
	const spawnModel = await testModelProvider(
		server,
		{
			workspace: store.pi,
			by,
			name: "Main model",
			script: [
				spawnCall({
					name: "scheduler",
					task: "Ask when we shall meet.",
					model: { provider: questionModel, model: "faux-1", thinking: "off" },
				}),
				"Started scheduler.",
			],
		},
		context,
	);
	const makeSession = (name: string) =>
		server.host.root(async (root) => {
			const things = await root.get(Things, {});
			const { workspace } = await makeWorkspace(
				things,
				SessionWorkspace,
				{
					workspace: store.pi,
					name,
					input: { shared: false, model: { provider: spawnModel, model: ids.model("faux-1"), thinking: "off" } },
					by: { kind: "person", person: by.person },
				},
				root,
			);
			return sessionOf(workspace);
		}, context);
	const session = await makeSession("Question origin");
	const other = await makeSession("Other session");
	await asOwner(async (root) => {
		const main = await root.get(AgentConversation, { session, conversation: ROOT_CONVERSATION });
		await main.submit!({ parts: ["Start a scheduler."], whenBusy: "steer", requestId: uuidv7() }, root);
	});
	const { rows } = await eventually(
		() =>
			server.host.root(
				async (root) => {
					const history = await root.get(SessionRequests, { session });
					return history.page({ closed: false, limit: 10 }, root);
				},
				context,
				{ principal: { kind: "worker", session } },
			),
		({ rows }) => rows.length === 1,
	);
	const [asked] = rows;
	assert.ok(asked);
	const { request } = asked;
	const readRequest = () => asOwner(async (root) => (await root.get(Request, { request })).read!({}, root));
	const origin = (await readRequest()).conversation;
	assert.ok(origin && origin.key !== ROOT_CONVERSATION, "the request stores the active subagent conversation");
	const readEntries = (session: SessionId, conversation: ConversationKey) =>
		asOwner(async (root) => {
			const feed = await root.get(AgentConversation, { session, conversation });
			return (await feed.entries!({ limit: 100, order: "ascending" }, root)).items as EntryRecord[];
		});
	const anchored = await eventually(readRequest, (view) => view.conversation?.entry !== undefined);
	assert.ok(anchored.conversation?.entry && anchored.conversation.toolCall);
	const { entry: anchor, key, toolCall, ancestors } = anchored.conversation;
	const conversation = key as ConversationKey;
	assert.notEqual(conversation, ROOT_CONVERSATION);
	const raised = { kind: "raised", request, conversation, toolCall } as const;
	const settled = {
		kind: "settled",
		request,
		conversation,
		toolCall,
		status: "resolved",
		answer: { text: "Tuesday" },
	} as const;
	const subagentEntries = () => readEntries(session, conversation);
	const says = (entries: EntryRecord[], text: string) =>
		entries.some((entry) =>
			entry.model?.some(
				(message) =>
					message.role === "assistant" &&
					message.content.some((part) => part.type === "text" && part.text === text),
			),
		);
	await eventually(subagentEntries, (entries) => says(entries, "Question raised. Continuing."));
	assert.equal((await readRequest()).outcome, null);

	await asOwner(async (root) => (await root.get(Request, { request })).answer!({ answer: settled.answer }, root));
	await eventually(readRequest, (view) => view.delivery === "delivered");
	const afterReply = await eventually(subagentEntries, (entries) => says(entries, "Reply received."));
	const cardsAndReplies = (entries: EntryRecord[]) => entries.filter(({ kind }) => kind === CARD || kind === REPLY);
	const before = cardsAndReplies(afterReply);
	assert.deepEqual(
		before.map(({ kind, data }) => ({ kind, data })),
		[
			{ kind: CARD, data: { request, toolCall } },
			{ kind: REPLY, data: { request, status: "resolved", answer: settled.answer, toolCall } },
		],
	);
	assert.equal(String(before[0]?.id), anchor);
	const runtime = await server.host.registry(ServerRuntime, context);
	const bridge = await server.host.registry(SessionDeliveries, context);
	const deliveryBridge = (await until(bridge, (current) => current !== undefined, context))!;
	const redeliver = (delivery: SessionRequestDelivery) =>
		server.host.root((root) => deliveryBridge.deliver(session, delivery, root), context);
	const runner = (await runtime.value.runner(context))!;
	// Discard the worker's acknowledgements and retry after it loses all in-memory state.
	await redeliver(raised);
	await redeliver(settled);
	const oldWorker = runtime.value.currentWorker(session);
	assert.ok(oldWorker);
	await runner.stop(session);
	assert.deepEqual(await redeliver(raised), {
		kind: "delivered",
		entry: anchor,
		...(ancestors === undefined ? {} : { ancestors }),
	});
	assert.deepEqual(await redeliver(settled), {
		kind: "delivered",
		entry: String(before[1]?.id),
		...(ancestors === undefined ? {} : { ancestors }),
	});
	assert.notEqual(runtime.value.currentWorker(session), oldWorker);
	assert.deepEqual(cardsAndReplies(await readEntries(session, ROOT_CONVERSATION)), []);
	assert.deepEqual(cardsAndReplies(await readEntries(other, ROOT_CONVERSATION)), []);
	assert.equal((await readRequest()).conversation?.entry, anchor);
	await server.host.root(async (root) => {
		const agents = await root.get(AgentStore, {});
		const { agentThing } = (await agents.agents.ofSession.page({ session }, 1, root)).items[0]!;
		await agents.archive({ agentThing, conversation, archived: true }, root);
	}, context);
	assert.deepEqual(await redeliver({ ...settled, request: "new-reply-for-archive" as RequestId }), { kind: "gone" });
	assert.deepEqual(await redeliver({ ...raised, request: "new-card-for-archive" as RequestId }), { kind: "gone" });
	assert.deepEqual(await redeliver(raised), {
		kind: "delivered",
		entry: anchor,
		...(ancestors === undefined ? {} : { ancestors }),
	});
	assert.deepEqual(await redeliver(settled), {
		kind: "delivered",
		entry: String(before[1]?.id),
		...(ancestors === undefined ? {} : { ancestors }),
	});
	assert.deepEqual(cardsAndReplies(await subagentEntries()), before);
	await (await thingsStore(server.host, context)).removeWorkspace({ workspace: session }, context);
	assert.deepEqual(await redeliver(settled), { kind: "gone" });
});

it("gives each joined elevation ask's conversation a committed card, delivers only status for elevation and Make, and tells the main conversation of a Take back", async (test) => {
	const context = withAbortSignal(test.signal, background);
	const server = await testServer({ idleMs: 60_000, plugins: [TEST_MODEL_PROVIDER] }, context);
	test.after(() => server.close(background));
	const by = await owner(server, context);
	const asOwner = <T>(use: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		server.host.root(use, context, { principal: by });
	const store = await thingsStore(server.host, context);
	const reviewer = await testModelProvider(
		server,
		{
			workspace: store.pi,
			by,
			name: "Reviewer model",
			script: ["Ready to review.", "Role status received."],
		},
		context,
	);
	const mainModel = await testModelProvider(
		server,
		{
			workspace: store.pi,
			by,
			name: "Main model",
			script: [
				spawnCall({
					name: "reviewer",
					task: "Get ready.",
					model: { provider: reviewer, model: "faux-1", thinking: "off" },
				}),
				"Reviewer started.",
				"Role status received.",
				"Make status received.",
				"Admin ended: noted.",
			],
		},
		context,
	);
	const session = await server.host.root(async (root) => {
		const { workspace } = await makeWorkspace(
			await root.get(Things, {}),
			SessionWorkspace,
			{
				workspace: store.pi,
				name: "Asking session",
				by: { kind: "person", person: by.person },
				input: { shared: false, model: { provider: mainModel, model: ids.model("faux-1"), thinking: "off" } },
			},
			root,
		);
		return sessionOf(workspace);
	}, context);
	await asOwner(async (root) => {
		const main = await root.get(AgentConversation, { session, conversation: ROOT_CONVERSATION });
		await main.submit!({ parts: ["Start a reviewer."], requestId: uuidv7(), whenBusy: "steer" }, root);
	});
	const agents = await server.host.get(AgentStore, {}, context);
	const {
		items: [agent],
	} = await agents.agents.ofSession.page({ session }, 1, context);
	assert.ok(agent);
	const { agentThing } = agent;
	const {
		items: [sub],
	} = await eventually(
		() => agents.subagents.of.page({ agentThing, archived: false }, 1, context),
		({ items }) => items.length === 1,
	);
	assert.ok(sub);
	const branch = sub.conversation;
	const asWorker = <T>(use: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		server.host.root(use, context, { principal: { kind: "worker", session } });
	const raise = (
		type: string,
		input: Record<string, never> | { kind: string },
		conversation: ConversationKey,
		invocation: string,
		workspace: WorkspaceId = session,
	) =>
		asWorker(async (ctx) =>
			(await ctx.get(SessionRequestWrites, { session })).raise(
				{
					type,
					input,
					workspace,
					why: "private request reason",
					origin: { conversation, toolCall: `tool-${invocation}` },
					invocation,
				},
				ctx,
			),
		);
	const read = (request: RequestId, at?: { conversation: ConversationKey; entry: string }) =>
		asOwner(async (ctx) =>
			(await ctx.get(Request, { request })).read!(at === undefined ? {} : { at: { session, ...at } }, ctx),
		);
	const feed = (conversation: ConversationKey) =>
		asOwner(async (ctx) => {
			const ref = await ctx.get(AgentConversation, { session, conversation });
			const { items } = await ref.entries!({ limit: 100, order: "ascending" }, ctx);
			return items as EntryRecord[];
		});
	const deliveries = await server.host.registry(SessionDeliveries, context);
	const bridge = (await until(deliveries, (current) => current !== undefined, context))!;
	const redeliver = (delivery: SessionRequestDelivery) =>
		server.host.root((ctx) => bridge.deliver(session, delivery, ctx), context);

	const role = await raise(AskElevation.name, {}, ROOT_CONVERSATION, "31", store.pi);
	assert.partialDeepStrictEqual((await read(role.request)).conversation, {
		session,
		key: ROOT_CONVERSATION,
		toolCall: "tool-31",
	});
	assert.deepEqual(await raise(AskElevation.name, {}, branch, "32", store.pi), role);
	assert.deepEqual(await raise(AskElevation.name, {}, branch, "33", store.pi), role);
	// The registered entry payloads carry a request ID; the assertions below check their exact shape.
	const requestOf = (entry: EntryRecord) => (entry.data as { readonly request: RequestId } | undefined)?.request;
	const card = (request: RequestId, conversation: ConversationKey) =>
		eventually(
			async () => (await feed(conversation)).find((entry) => entry.kind === CARD && requestOf(entry) === request),
			(entry) => entry !== undefined,
		);
	const primary = await card(role.request, ROOT_CONVERSATION);
	const joined = await card(role.request, branch);
	assert.ok(primary && joined);
	assert.deepEqual(primary.data, { request: role.request, toolCall: "tool-31" });
	assert.deepEqual(joined.data, { request: role.request, toolCall: "tool-32" });
	assert.equal(primary.model, undefined);
	assert.equal(joined.model, undefined);
	await eventually(
		() => read(role.request),
		(view) => view.conversation?.entry === String(primary.id),
	);
	await eventually(async () => {
		const fromCard = await read(role.request, { conversation: branch, entry: String(joined.id) });
		assert.partialDeepStrictEqual(fromCard.conversation, {
			session,
			key: branch,
			entry: String(joined.id),
			ancestors: [ROOT_CONVERSATION],
		});
	});
	await refused(read(role.request, { conversation: branch, entry: String(primary.id) }));
	await refused(read(role.request, { conversation: ROOT_CONVERSATION, entry: String(joined.id) }));
	await asOwner(async (ctx) =>
		(await ctx.get(Request, { request: role.request })).answer!(
			{ answer: { workspace: store.pi, until: NO_TIME } },
			ctx,
		),
	);
	const make = await raise(ThingRequest.name, { kind: DocumentKind.name }, ROOT_CONVERSATION, "34");
	const made = await asOwner(async (ctx) =>
		(await ctx.get(Request, { request: make.request })).answer!(
			{
				answer: { kind: DocumentKind.name, name: "Not in a notice", input: { markdown: "private Make input" } },
			},
			ctx,
		),
	);
	assert.equal(made?.kind, "resolved");
	const madeCard = await card(make.request, ROOT_CONVERSATION);
	assert.ok(madeCard);
	await eventually(
		() => read(make.request),
		(view) => view.conversation?.entry === String(madeCard.id),
	);

	const notices = (conversation: ConversationKey) =>
		eventually(
			async () => (await feed(conversation)).filter(({ kind }) => kind === NOTICE),
			(rows) => rows.length === (conversation === branch ? 1 : 2),
		);
	for (const conversation of [ROOT_CONVERSATION, branch]) {
		const expected = [role.request, ...(conversation === branch ? [] : [make.request])];
		for (const entry of await notices(conversation)) {
			const request = expected.find((id) => requestOf(entry) === id);
			assert.ok(request);
			assert.deepEqual(entry.data, { request, status: "resolved" });
			assert.deepEqual(
				entry.model?.map(({ content }) => content),
				[`Request status update (JSON): ${JSON.stringify({ request, status: "resolved" })}`],
			);
		}
	}
	// The elevation the approval gave, taken back by the owner: the agents told in the main conversation.
	await asOwner(async (ctx) =>
		withTicks(await ctx.get(Workspace, { workspace: store.pi }), "share")!.takeBack(
			{ party: { kind: "agent", session } },
			ctx,
		),
	);
	const [ended] = await eventually(
		async () => (await feed(ROOT_CONVERSATION)).filter(({ kind }) => kind === "pi.things.elevation-ended"),
		(rows) => rows.length === 1,
	);
	assert.partialDeepStrictEqual(ended!.data, { kind: "elevation", why: "taken-back" });
	assert.match(
		String(ended!.model?.[0]?.content),
		/^Your Admin at Root \(.+\) ended: taken back by .+\. pi__things__workspace__ask_elevation asks for it again/,
		"the agents told in their main conversation",
	);
	const runtime = await server.host.registry(ServerRuntime, context);
	const runner = (await runtime.value.runner(context))!;
	const before = await notices(branch);
	await runner.stop(session);
	assert.deepEqual(
		await redeliver({ kind: "card", request: role.request, conversation: branch, toolCall: "tool-32" }),
		{
			kind: "delivered",
			entry: String(joined.id),
			ancestors: [ROOT_CONVERSATION],
		},
	);
	assert.deepEqual(
		await redeliver({ kind: "notice", request: role.request, conversation: branch, status: "resolved" }),
		{
			kind: "delivered",
			entry: String(before[0]?.id),
			ancestors: [ROOT_CONVERSATION],
		},
	);
	assert.deepEqual(await notices(branch), before);
	assert.equal((await feed(branch)).filter(({ kind }) => kind === CARD).length, 1);
	const absent = { kind: "notice", request: role.request, conversation: "9000", status: "resolved" } as const;
	assert.deepEqual(await redeliver(absent), { kind: "gone" });
	assert.deepEqual(await redeliver({ ...absent, conversation: "9007199254740993" }), { kind: "gone" });
	await agents.archive({ agentThing, conversation: branch, archived: true }, context);
	assert.deepEqual(await redeliver({ ...absent, request: make.request, conversation: branch }), { kind: "gone" });
	assert.deepEqual(
		await redeliver({ kind: "card", request: make.request, conversation: branch, toolCall: "no-card" }),
		{ kind: "gone" },
	);
	assert.deepEqual(await notices(branch), before);
});

it("delivers a registered request from a real subagent tool and wakes only its conversation with status", async (test) => {
	const context = withAbortSignal(test.signal, background);
	const server = await testServer({ idleMs: 60_000, plugins: [TEST_MODEL_PROVIDER, REQUEST_RAISE_PROBE] }, context);
	test.after(() => server.close(background));
	const by = await owner(server, context);
	const { pi: workspace } = await thingsStore(server.host, context);
	const as = <T>(principal: PiRoamPrincipal, use: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		server.host.root(use, context, { principal });
	const model = (name: string, script: string[]) =>
		testModelProvider(server, { workspace, by, name, script }, context);
	const input = { subject: "Private review subject" };
	const review = await model("Review model", [
		callAnswer("codemode", { code: `return await tools.request_raise_probe__review(${JSON.stringify(input)});` }),
		"Waiting for the review.",
		"Review status received.",
	]);
	const spawn = await model("Main model", [
		spawnCall({
			name: "reviewer",
			task: "Request a review.",
			model: { provider: review, model: "faux-1", thinking: "off" },
		}),
		"Reviewer started.",
	]);
	const makeSession = (name: string) =>
		server.host.root(async (ctx) => {
			const made = await makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{
					workspace,
					name,
					input: { shared: false, model: { provider: spawn, model: ids.model("faux-1"), thinking: "off" } },
					by: { kind: "person", person: by.person },
				},
				ctx,
			);
			return sessionOf(made.workspace);
		}, context);
	const session = await makeSession("Review origin");
	const other = await makeSession("Unrelated session");
	const responder = await person(server, { name: "Private responder", role: "participant", in: [session] }, context);
	const gates = { card: deliveryGate(), notice: deliveryGate() };
	const registry = await server.host.registry(SessionDeliveries, context);
	const bridge = (await until(registry, (current) => current !== undefined, context))!;
	const deliver = bridge.deliver.bind(bridge);
	test.mock.method(
		bridge,
		"deliver",
		async (to: SessionId, delivery: SessionRequestDelivery, ctx: Ctx<PiRoamPrincipal>) => {
			const result = await deliver(to, delivery, ctx);
			if (to !== session || (delivery.kind !== "card" && delivery.kind !== "notice")) return result;
			const gate = gates[delivery.kind];
			if (gate.held) {
				gate.retried.resolve(result);
				return result;
			}
			// Contact the real worker and let it commit, but lose the first acknowledgement on its way back to Things.
			gate.held = true;
			gate.placed.resolve(result);
			await awaitWithContext(gate.drop.promise, ctx);
			throw new Error(`Lost the first Review ${delivery.kind} acknowledgement`);
		},
	);
	const { value: runtime } = await server.host.registry(ServerRuntime, context);
	const runner = await runtime.runner(context);
	assert.ok(runner);
	const ancestors = [ROOT_CONVERSATION];
	const restartBeforeRetry = async (kind: keyof typeof gates, entry: string) => {
		const gate = gates[kind];
		const expected = { kind: "delivered", entry, ancestors };
		assert.deepEqual(await gate.placed.promise, expected);
		const old = runtime.currentWorker(session);
		assert.ok(old);
		await runner.stop(session);
		assert.equal(runtime.currentWorker(session), undefined);
		gate.drop.resolve();
		const retried = await awaitWithContext(
			gate.retried.promise,
			within(`Things retried the Review ${kind}`, context),
		);
		assert.deepEqual(retried, expected);
		const restarted = runtime.currentWorker(session);
		assert.ok(restarted && restarted !== old);
	};
	const main = { session, conversation: ROOT_CONVERSATION };
	const otherMain = { session: other, conversation: ROOT_CONVERSATION };
	const feedEntries = (where: typeof main) =>
		as(by, async (ctx) => {
			const feed = await ctx.get(AgentConversation, where);
			// The feed carries Durable's entries as unknown values on the wire.
			return (await feed.entries!({ order: "ascending", limit: 100 }, ctx)).items as EntryRecord[];
		});
	const idleAfter = (where: typeof main, text: string) =>
		as(by, async (ctx) => {
			const feed = await ctx.get(AgentConversation, where);
			return (await until(
				feed.view!,
				(state) => {
					const view = state as ConversationView | null;
					return (
						view?.docs["pi.live"]?.run === undefined &&
						view?.entries.some((entry) =>
							entry.model?.some(
								(message) =>
									message.role === "assistant" &&
									message.content.some((part) => part.type === "text" && part.text === text),
							),
						) === true
					);
				},
				within(text, ctx),
			)) as ConversationView;
		});
	await as(by, async (ctx) => {
		const feed = await ctx.get(AgentConversation, main);
		await feed.submit!({ parts: ["Start a reviewer."], requestId: uuidv7(), whenBusy: "steer" }, ctx);
	});
	const thing = await agentThingOf(server.host, session, context);
	const conversation = await as(by, async (ctx) => {
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
		const subagents = await until(
			agent.subagents!,
			({ rows }) => rows.length === 1,
			within("reviewer registered", ctx),
		);
		return subagents.rows[0]!.conversation;
	});
	assert.notEqual(conversation, ROOT_CONVERSATION);
	const origin = { session, conversation };
	// The conversation finished its turn without a person answering: the tool returned a receipt, not a parked call.
	const first = await idleAfter(origin, "Waiting for the review.");
	await idleAfter(main, "Reviewer started.");
	const otherBefore = await feedEntries(otherMain);
	const mainBefore = await feedEntries(main);
	const inbox = await as(responder, async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		return inbox.actionablePage({ limit: 10 }, ctx);
	});
	assert.equal(inbox.rows.length, 1);
	const [row] = inbox.rows;
	assert.ok(row);
	const { request } = row;
	assert.equal(row.canAnswer, true);
	const receipt = first.entries
		.flatMap((entry) => entry.model ?? [])
		.find((message) => message.role === "toolResult" && message.toolName === "codemode");
	assert.ok(receipt?.role === "toolResult");
	const text = receipt.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
	assert.equal(receipt.isError, false, text);
	assert.deepEqual(JSON.parse(text.slice(text.indexOf("{"))), { request, status: "open" });

	const requestWhen = (what: string, done: (view: RequestView) => boolean) =>
		as(responder, async (ctx) => {
			const held = await ctx.get(Request, { request });
			const { revision } = await ctx.get(RequestInbox, {});
			const waiting = within(what, ctx);
			let seen = await until(revision, () => true, waiting);
			for (;;) {
				// Read after taking the revision so an acknowledgement racing the read is not missed.
				const view = await held.read!({}, ctx);
				if (done(view)) return view;
				seen = await until(revision, (current) => current !== seen, waiting);
			}
		});
	const read = () => as(responder, async (ctx) => (await ctx.get(Request, { request })).read!({}, ctx));
	const deliveriesIn = (rows: readonly EntryRecord[]) =>
		rows.filter(({ kind }) => kind === CARD || kind === NOTICE || kind === REPLY);
	assert.deepEqual(deliveriesIn(mainBefore), []);
	assert.deepEqual(deliveriesIn(otherBefore), []);
	await awaitWithContext(gates.card.placed.promise, within("first Review card placement", context));
	const cards = deliveriesIn(await feedEntries(origin));
	assert.equal(cards.length, 1);
	const [card] = cards;
	assert.ok(card);
	const at = { ...origin, entry: String(card.id) };
	assert.equal((await read()).conversation?.entry, undefined, "Things has not acknowledged the committed card");
	await restartBeforeRetry("card", at.entry);
	const anchored = await requestWhen(
		"Things acknowledged the retried Review card",
		(view) => view.conversation?.entry !== undefined,
	);
	const toolCall = anchored.conversation?.toolCall;
	assert.ok(toolCall, "the card has a tool call anchor");
	assert.ok(toolCall.startsWith(`${receipt.toolCallId}/`), "the card is anchored to the code-mode tool invocation");
	assert.equal(card.kind, CARD);
	assert.deepEqual(card.data, { request, toolCall });
	assert.equal(card.model, undefined);
	assert.deepEqual(anchored.conversation, { session, key: conversation, entry: at.entry, toolCall, ancestors });
	assert.deepEqual(deliveriesIn(await feedEntries(origin)), [card]);
	const answer = { accepted: false };
	await as(responder, async (ctx) => {
		const held = await ctx.get(Request, { request });
		const fromCard = await held.read!({ at }, ctx);
		assert.deepEqual(fromCard, anchored);
		assert.partialDeepStrictEqual(fromCard, {
			type: "roam-test-request-raise-probe.review",
			workspace: session,
			title: "Review",
			description: input.subject,
			input,
			canAnswer: true,
			outcome: null,
		});
		await refused(held.read!({ at: { ...at, conversation: ROOT_CONVERSATION } }, ctx));
		const outcome = await held.answer!({ answer }, ctx);
		assert.partialDeepStrictEqual(outcome, { kind: "resolved", request, result: answer });
	});

	// No input is sent to the idle reviewer after the receipt. Only the notice can start this model turn.
	await idleAfter(origin, "Review status received.");
	await awaitWithContext(gates.notice.placed.promise, within("first Review notice placement", context));
	const afterReply = await feedEntries(origin);
	const delivered = deliveriesIn(afterReply);
	assert.equal(delivered.length, 2);
	const [keptCard, notice] = delivered;
	assert.deepEqual(keptCard, card);
	assert.ok(notice);
	const status = { request, status: "resolved" } as const;
	assert.equal(notice.kind, NOTICE);
	assert.deepEqual(notice.data, status);
	assert.deepEqual(
		notice.model?.map(({ timestamp: _timestamp, ...message }) => message),
		[{ role: "user", content: `Request status update (JSON): ${JSON.stringify(status)}` }],
	);

	assert.equal((await read()).delivery, "pending", "Things has not acknowledged the committed notice");
	await restartBeforeRetry("notice", String(notice.id));
	await requestWhen("Things acknowledged the retried Review notice", ({ delivery }) => delivery === "delivered");
	assert.deepEqual(await feedEntries(origin), afterReply);
	// Things committed both automatic retries. Neither other conversation's stored transcript changed.
	assert.deepEqual(await feedEntries(main), mainBefore);
	assert.deepEqual(await feedEntries(otherMain), otherBefore);
});

/** Holds an acknowledgement after the worker commits, then reports what the Things job got on retry. */
function deliveryGate() {
	return {
		held: false,
		placed: Promise.withResolvers<SessionRequestDeliveryResult>(),
		drop: Promise.withResolvers<void>(),
		retried: Promise.withResolvers<SessionRequestDeliveryResult>(),
	};
}

/** A barrier at the storage commit admitting a particular queued submission. */
async function queued(durable: Harness, requestId: string, context: Context): Promise<SubmissionRecord> {
	const found = Promise.withResolvers<SubmissionRecord>();
	const observation = durable.observeCommits({
		advance: ({ changes }) => {
			for (const change of changes) {
				if (
					change.type === "submission" &&
					change.value.requestId === requestId &&
					change.value.status === "queued"
				) {
					found.resolve(change.value);
				}
			}
		},
		end: () => {},
	});
	try {
		return await awaitWithContext(found.promise, context);
	} finally {
		observation.detach();
	}
}
