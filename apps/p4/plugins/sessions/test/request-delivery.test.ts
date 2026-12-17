// p4-test: heavy

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	awaitWithContext,
	BACKGROUND_CONTEXT as background,
	type Context,
	type Ctx,
	defineFacet,
	type P4Principal,
	Request,
	type RequestId,
	type SessionId,
	type SessionRequestDelivery,
	SessionRequests,
	sessionOf,
	until,
	uuidv7,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { type ConversationKey, conversationKey } from "@earendil-works/p4/v1/harness";
import { makeWorkspace, ServerRuntime, SessionDeliveries, Things } from "@earendil-works/p4/v1/server";
import {
	callAnswer,
	ids,
	owner,
	ROOT_CONVERSATION,
	refused,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	thingsStore,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage } from "@earendil-works/p4/v1/worker";
import { HarnessSettings } from "@earendil-works/p4/v1/worker/harness";
import type { Conversation, EntryRecord, Harness, SubmissionRecord } from "@earendil-works/pi-durable";
import { conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { FAUX, harnessWorld, holdingOf, ModelProviderKind, PROVIDER, SETTINGS } from "../../../test/harness-world.ts";
import { eventually } from "../../../test/until.ts";
import { AgentConversation, SessionWorkspace } from "../contract.ts";
import { RequestDeliveries } from "../own.ts";
import { placeRequestDelivery, serveRequestDeliveries } from "../request-delivery.ts";
import { stopConversation } from "../stop.ts";
import { AgentStore } from "../store.ts";

const SESSION = ids.session("asking-session");
const REQUEST = "question-1" as RequestId;
const TOOL_CALL = "the-exact-tool-call";
const CARD = "pi.things.request";
const REPLY = "pi.things.reply";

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
	"places a reply after model failure and leaves a reply queued when p4 stopped that failed run",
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
		const deliver = (principal: P4Principal) =>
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
	const asOwner = <T>(use: (ctx: Ctx<P4Principal>) => Promise<T>) => server.host.root(use, context, { principal: by });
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
				callAnswer("subagent", {
					action: "spawn",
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
	assert.deepEqual(await redeliver(settled), {
		kind: "delivered",
		entry: String(before[1]?.id),
		...(ancestors === undefined ? {} : { ancestors }),
	});
	assert.deepEqual(cardsAndReplies(await subagentEntries()), before);
	await (await thingsStore(server.host, context)).removeWorkspace({ workspace: session }, context);
	assert.deepEqual(await redeliver(settled), { kind: "gone" });
});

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
