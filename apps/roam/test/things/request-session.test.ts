// Worker raises, Question delivery and status-only history over separate authenticated in-memory links.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { type TestContext, test } from "node:test";
import {
	awaitWithContext,
	bool,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	epochNow,
	epochPlus,
	type Facet,
	isChordError,
	memoryLinkPair,
	obj,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	Question,
	QuestionDelivery,
	Request,
	type RequestId,
	RequestInbox,
	SessionId,
	SessionRequestDelivery,
	type SessionRequestDeliveryResult,
	SessionRequests,
	SessionRequestWrites,
	sessionOf,
	str,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { raiseAsServer, SessionDeliveries, serveRequestTypes, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, refused, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { CHAINED, RetryState } from "../../src/things/jobs.ts";
import { RequestV1 } from "../../src/things/request-contract.ts";
import { RequestStore } from "../../src/things/request-store.ts";
import { eventually } from "../until.ts";
import { TestArea, TestSession } from "./kinds.ts";
import { type World, world } from "./world.ts";

const requestSessionPlugin = plugin("test.request-session");
const BY = { kind: "plugin", plugin: requestSessionPlugin.name } as const;
const ReviewForm = {
	version: 1,
	input: obj({ subject: str() }),
	answer: obj({ accepted: bool() }),
	answeredBy: { atLeast: "participant" },
} as const;
const Review = requestSessionPlugin.request("review", { ...ReviewForm, workerRaise: true });
const UnoptedReview = requestSessionPlugin.request("unopted-review", ReviewForm);
/** A gate's request: its asker learns the outcome otherwise, so settling places no status entry. */
const GateReview = requestSessionPlugin.request("gate-review", { ...ReviewForm, workerRaise: true, notice: false });
const PersonReview = requestSessionPlugin.request("person-review", {
	...ReviewForm,
	workerRaise: true,
	raisedBy: "people",
});
const REVIEWS = {
	name: requestSessionPlugin.name,
	facet: defineFacet((_host, self) => serveRequestTypes(self, [Review, UnoptedReview, PersonReview, GateReview])),
};
const HOUR = 60 * 60_000;
const BRIDGE = "test.session-deliveries";
const DELIVERY_JOB = "pi.things.place-request";
const LEGACY_DELIVERY_JOB = "pi.things.deliver-request";
const PRIVATE_ANSWER = "Private answer";
const denied = (error: unknown) => isChordError(error, "forbidden");
const missing = "missing-request" as RequestId;
const notGiven = (error: unknown) =>
	isChordError(error, "forbidden") && error.message === "things: the request is not given to this caller";

const deliveryFacet = (deliver: (delivery: SessionRequestDelivery) => Promise<SessionRequestDeliveryResult>) =>
	defineFacet((_host, self) =>
		self.contribute(SessionDeliveries, {
			deliver: (_session, delivery) => deliver(delivery),
			main: async () => ({ kind: "main", conversation: "1" }),
		}),
	);

async function setup(
	t: TestContext,
	bridge?: Facet<PiRoamPrincipal>,
	beside: readonly PluginFacet<PiRoamPrincipal>[] = [],
) {
	const w = await world(context, bridge === undefined ? beside : [...beside, { name: BRIDGE, facet: bridge }]);
	t.after(() => w.close(context));
	const store = await thingsStore(w.host, context);
	const workspace = await store.makeWorkspace(
		{ workspace: store.pi, kind: TestArea.name, name: "Release", input: {}, by: BY },
		context,
	);
	const session = async (name: string) =>
		sessionOf(
			await store.makeWorkspace(
				{ workspace, kind: TestSession.name, name, input: { shared: true }, by: BY },
				context,
			),
		);
	const a = await session("First session");
	const b = await session("Second session");
	const name = "Private recipient";
	const person = await store.createPerson({ name, madeBy: BY }, context);
	await store.setRole(
		{ workspace, party: { kind: "person", person }, role: "participant", source: BY, by: BY },
		context,
	);
	const recipient = { kind: "person", name, person } as const;
	const raise = (asking?: SessionId) =>
		w.host.root(async (ctx) => {
			const { request } = await raiseAsServer(
				await ctx.get(Things, {}),
				Question,
				{
					workspace,
					by: asking === undefined ? BY : { kind: "agent", session: asking },
					to: [person],
					why: "Private reason for asking",
					input: { question: "Private question" },
					lasts: HOUR,
				},
				ctx,
			);
			return request;
		}, context);
	const respond = (request: RequestId, how: "answer" | "decline") =>
		w.host.root(
			async (ctx) => {
				const held = await ctx.get(Request, { request });
				assert.ok(held.answer && held.decline);
				return how === "answer"
					? held.answer({ answer: { text: PRIVATE_ANSWER } }, ctx)
					: held.decline({ why: "Private decline reason" }, ctx);
			},
			context,
			{ principal: recipient },
		);
	return { w, store, workspace, a, b, recipient, raise, respond };
}

async function from<A>(
	w: World,
	principal: PiRoamPrincipal,
	use: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>,
): Promise<A> {
	const [server, client] = memoryLinkPair();
	const reader = createHost<PiRoamPrincipal>({
		onError: (error) => assert.fail(`request reader error ${error.kind}`),
	});
	w.host.accept(server, { principal }, context);
	reader.connect(client, { principal: { kind: "server" } }, context);
	try {
		await reader.load([], context);
		return await reader.root(use, context);
	} finally {
		await reader.close(context);
	}
}

const ask = {
	type: Question.name,
	input: { question: "Proceed?", choices: ["Yes", "No"] },
	why: "Private reason for asking",
	origin: { conversation: "2", toolCall: "call_1" },
	invocation: "11",
};

test("worker writes bind the exact worker, target, eligible people and durable origin", async (t) => {
	const { w, store, a, b, recipient } = await setup(t);
	const stranger = await store.createPerson({ name: "No role here", madeBy: BY }, context);
	const absent = ids.session("unavailable");
	await from(w, { kind: "worker", session: absent }, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session: absent });
		await assert.rejects(() => writes.raise({ ...ask, to: [stranger] }, ctx), denied);
	});
	const own = await from(w, { kind: "worker", session: a }, async (ctx) => {
		await assert.rejects(() => ctx.get(SessionRequestWrites, { session: b }), denied);
		const writes = await ctx.get(SessionRequestWrites, { session: a });
		await assert.rejects(
			() => writes.raise({ ...ask, to: [recipient.person, stranger] }, ctx),
			(error) => isChordError(error, "invalid"),
		);
		await assert.rejects(
			() => writes.raise({ ...ask, input: { ...ask.input, choices: ["Yes"] } }, ctx),
			(error) => isChordError(error, "invalid"),
		);
		const original = await writes.raise({ ...ask, to: [recipient.person] }, ctx);
		assert.deepEqual(await writes.raise(ask, ctx), original);
		const otherConversation = await writes.raise({ ...ask, origin: { ...ask.origin, conversation: "3" } }, ctx);
		assert.notEqual(original.request, otherConversation.request);
		return original.request;
	});
	const requests = w.rows("requests");
	assert.equal(requests.length, 2);
	assert.equal(w.rows("request-addressees").length, 2);
	const row = requests.find(({ request }) => request === own);
	assert.ok(row && typeof row.origin === "string" && typeof row.by === "string");
	assert.equal(row.workspace, a);
	assert.deepEqual(JSON.parse(row.by), { kind: "agent", session: a });
	assert.deepEqual(JSON.parse(row.origin), ask.origin);
	assert.equal(w.rows("request-addressees").find(({ request }) => request === own)?.person, recipient.person);
	await from(w, { kind: "worker", session: b }, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session: b });
		for (const request of [own, missing]) {
			await assert.rejects(
				() => writes.withdraw({ request }, ctx),
				notGiven,
				"another session's request looks missing to withdraw",
			);
		}
	});
	await from(w, recipient, async (ctx) => {
		const held = await ctx.get(Request, { request: own });
		assert.ok(held.read && held.answer);
		const view = await held.read({}, ctx);
		assert.equal(view.conversation, undefined);
		const legacy = await ctx.get(RequestV1, { request: own });
		assert.deepEqual(await legacy.read!({}, ctx), view);
		await assert.rejects(
			() => held.answer!({ answer: { text: "Maybe" } }, ctx),
			(error) => isChordError(error, "invalid"),
		);
		assert.equal((await held.answer({ answer: { text: "Yes" } }, ctx))?.kind, "resolved");
	});
	await from(w, { kind: "worker", session: a }, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session: a });
		const settled = { request: own, status: "resolved" };
		assert.deepEqual(await writes.raise(ask, ctx), settled);
		assert.deepEqual(await writes.withdraw({ request: own }, ctx), settled);
	});
	assert.equal(w.rows("requests").length, 2);
	assert.equal(w.rows("request-addressees").length, 2);
});

const review = { ...ask, type: Review.name, input: { subject: "Release notes" } };

test("a worker can raise only a registered type that opts in and permits agents", async (t) => {
	const { w, a } = await setup(t, undefined, [REVIEWS]);
	await from(w, { kind: "worker", session: a }, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session: a });
		for (const type of ["test.request-session.missing", UnoptedReview.name]) {
			await refused(writes.raise({ ...review, type }, ctx), "invalid", "requestTypeUnavailable");
		}
		await refused(writes.raise({ ...review, type: PersonReview.name }, ctx), "forbidden", "notGiven");
		await refused(writes.raise({ ...review, input: { subject: 2 } }, ctx), "invalid", "requestInputInvalid");
	});
	assert.deepEqual(w.rows("requests"), []);
});

test("a type without notice places its card and wakes its raising task instead of a status entry when it settles", async (t) => {
	const deliveries: SessionRequestDelivery[] = [];
	const { w, a, recipient } = await setup(
		t,
		deliveryFacet(async (delivery) => {
			deliveries.push(delivery);
			return { kind: "delivered", entry: `committed ${delivery.kind}` };
		}),
		[REVIEWS],
	);
	const { request } = await from(w, { kind: "worker", session: a }, async (ctx) =>
		(await ctx.get(SessionRequestWrites, { session: a })).raise(
			{ ...review, type: GateReview.name, to: [recipient.person] },
			ctx,
		),
	);
	await from(w, recipient, async (ctx) =>
		(await ctx.get(Request, { request })).answer!({ answer: { accepted: true } }, ctx),
	);
	await eventually(() =>
		assert.partialDeepStrictEqual(w.rows("request-conversations"), [
			{ request, ...review.origin, card: "delivered", entry: "committed card" },
		]),
	);
	await eventually(
		() => w.runs(DELIVERY_JOB),
		(runs) => runs === 0,
	);
	const { conversation, toolCall } = review.origin;
	assert.deepEqual(
		deliveries,
		[
			{ kind: "card", request, conversation, toolCall },
			// The raising task (the invocation): a gate's parked call, woken with the status and the result.
			{
				kind: "wake",
				request,
				conversation,
				task: review.invocation,
				status: "resolved",
				result: { accepted: true },
			},
		],
		"settling a type without notice wakes its raising task, and places no status entry",
	);
});

test("a type without notice still only wakes its task when it settles after its type is gone", async (t) => {
	const deliveries: SessionRequestDelivery[] = [];
	const { w, a, recipient } = await setup(
		t,
		deliveryFacet(async (delivery) => {
			deliveries.push(delivery);
			return { kind: "delivered", entry: `committed ${delivery.kind}` };
		}),
		[REVIEWS],
	);
	const worker = { kind: "worker", session: a } as const;
	const { request } = await from(w, worker, async (ctx) =>
		(await ctx.get(SessionRequestWrites, { session: a })).raise(
			{ ...review, type: GateReview.name, to: [recipient.person] },
			ctx,
		),
	);
	// Its plugin gone (a restart before it registers again, an uninstall): the raise decided, not the registry now.
	await w.reload(
		REVIEWS.name,
		context,
		defineFacet(() => {}),
	);
	await from(w, worker, async (ctx) =>
		(await ctx.get(SessionRequestWrites, { session: a })).withdraw({ request }, ctx),
	);
	await eventually(
		() => w.runs(DELIVERY_JOB),
		(runs) => runs === 0,
	);
	assert.deepEqual(
		deliveries.map(({ kind }) => kind),
		["card", "wake"],
		"a type without notice wakes its task, never a status entry, whether its type is registered or not",
	);
});

test("a registered worker request settles through its own form and delivers status only", async (t) => {
	const deliveries: SessionRequestDelivery[] = [];
	const { w, a, recipient } = await setup(
		t,
		deliveryFacet(async (delivery) => {
			deliveries.push(delivery);
			return { kind: "delivered", entry: `committed ${delivery.kind}` };
		}),
		[REVIEWS],
	);
	const worker = { kind: "worker", session: a } as const;
	const raised = await from(w, worker, async (ctx) =>
		(await ctx.get(SessionRequestWrites, { session: a })).raise({ ...review, to: [recipient.person] }, ctx),
	);
	const { request } = raised;
	assert.equal(raised.status, "open");
	const outcome = await from(w, recipient, async (ctx) => {
		const held = await ctx.get(Request, { request });
		assert.ok(held.answer);
		return held.answer({ answer: { accepted: false } }, ctx);
	});
	assert.ok(outcome?.kind === "resolved");
	assert.deepEqual(outcome.result, { accepted: false });
	await from(w, worker, async (ctx) => {
		const history = await ctx.get(SessionRequests, { session: a });
		const row = await history.read({ request }, ctx);
		assert.deepEqual(row, {
			request,
			type: Review.name,
			status: "resolved",
			raisedAt: row.raisedAt,
			expiresAt: epochPlus(row.raisedAt, Review.lasts),
			closedAt: outcome.at,
		});
	});
	assert.equal(w.rows("requests").length, 1);
	assert.partialDeepStrictEqual(
		w.rows("requests")[0],
		{ request, workspace: a, origin: JSON.stringify(review.origin), delivery: null },
		"an admitted worker raise records its origin",
	);
	await eventually(() => {
		assert.partialDeepStrictEqual(w.rows("request-conversations"), [
			{ request, ...review.origin, card: "delivered", entry: "committed card", delivery: "delivered" },
		]);
	});
	const { conversation, toolCall } = review.origin;
	assert.deepEqual(
		deliveries.filter(({ kind }) => kind === "card"),
		[{ kind: "card", request, conversation, toolCall }],
	);
	assert.deepEqual(
		deliveries.filter(({ kind }) => kind !== "card"),
		[{ kind: "notice", request, conversation, status: "resolved" }],
	);
});

test("an exact retry of a pre-delivery worker request finds its receipt without adding an origin", async (t) => {
	const { w, a, recipient } = await setup(t, undefined, [REVIEWS]);
	const { conversation, toolCall } = review.origin;
	// This is the persisted shape once written by worker raises of custom types: a retry key with no origin.
	const { request } = await w.host.root(
		async (ctx) =>
			raiseAsServer(
				await ctx.get(Things, {}),
				Review,
				{
					workspace: a,
					by: { kind: "agent", session: a },
					key: `worker-ask:${conversation}:${review.invocation}:${toolCall}`,
					input: review.input,
					why: review.why,
				},
				ctx,
			),
		context,
	);
	const retry = () =>
		from(w, { kind: "worker", session: a }, async (ctx) =>
			(await ctx.get(SessionRequestWrites, { session: a })).raise(review, ctx),
		);
	assert.deepEqual(await retry(), { request, status: "open" }, "a pre-delivery retry returns the original receipt");
	await from(w, recipient, async (ctx) =>
		(await ctx.get(Request, { request })).answer!({ answer: { accepted: false } }, ctx),
	);
	assert.deepEqual(await retry(), { request, status: "resolved" });
	assert.partialDeepStrictEqual(w.rows("requests"), [{ request, origin: null }]);
	assert.deepEqual(w.rows("request-conversations"), []);
	assert.equal(w.runs(DELIVERY_JOB), 0);
});

test("a server raise attributed to agents does not get worker delivery or withdrawal", async (t) => {
	const { w, a, recipient } = await setup(t, undefined, [REVIEWS]);
	const { request } = await w.host.root(
		async (ctx) =>
			raiseAsServer(
				await ctx.get(Things, {}),
				Review,
				{ workspace: a, by: { kind: "agent", session: a }, input: review.input, why: review.why },
				ctx,
			),
		context,
	);
	await from(w, { kind: "worker", session: a }, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session: a });
		await assert.rejects(() => writes.withdraw({ request }, ctx), notGiven, "no worker membership to withdraw");
	});
	await from(w, recipient, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	assert.deepEqual(w.rows("request-conversations"), []);
	assert.equal(w.runs(DELIVERY_JOB), 0);
});

test("a generic worker request uses its stored destination even if its type is removed", async (t) => {
	const deliveries: SessionRequestDelivery[] = [];
	let now = epochNow();
	t.mock.method(Date, "now", () => now);
	const { w, a, b, recipient } = await setup(
		t,
		deliveryFacet(async (delivery) => {
			deliveries.push(delivery);
			return { kind: "delivered", entry: `committed ${delivery.kind}` };
		}),
		[REVIEWS],
	);
	const worker = { kind: "worker", session: a } as const;
	const raise = (invocation: string, conversation: string) =>
		from(w, worker, async (ctx) =>
			(await ctx.get(SessionRequestWrites, { session: a })).raise(
				{ ...review, invocation, origin: { conversation, toolCall: `call-${invocation}` } },
				ctx,
			),
		);
	const { request: declined } = await raise("21", "2");
	const { request: withdrawn } = await raise("22", "3");
	const { request: expired } = await raise("23", "4");
	await from(w, { kind: "worker", session: b }, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session: b });
		await assert.rejects(() => writes.withdraw({ request: withdrawn }, ctx), notGiven);
	});
	const outcome = await from(w, recipient, async (ctx) =>
		(await ctx.get(Request, { request: declined })).decline!({ why: "private decline reason" }, ctx),
	);
	assert.equal(outcome?.kind, "declined");
	await w.reload(
		REVIEWS.name,
		context,
		defineFacet(() => {}),
	);
	await from(w, worker, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session: a });
		await refused(writes.raise(review, ctx), "invalid", "requestTypeUnavailable");
		assert.deepEqual(await writes.withdraw({ request: withdrawn }, ctx), { request: withdrawn, status: "closed" });
		const history = await ctx.get(SessionRequests, { session: a });
		now = (await history.read({ request: expired }, ctx)).expiresAt;
		// A successful write prompts the deadline loop to check the clock.
		await writes.withdraw({ request: withdrawn }, ctx);
	});
	await eventually(
		() => w.rows("requests").find(({ request }) => request === expired)?.closedAt,
		(closedAt) => closedAt === now,
	);
	await eventually(
		() => w.runs(DELIVERY_JOB),
		(runs) => runs === 0,
	);
	const destinations = w.rows("request-conversations");
	assert.equal(destinations.length, 3);
	for (const row of destinations) {
		assert.equal(row.card, "delivered");
		assert.equal(row.delivery, "delivered", "a notice is delivered without consulting the type registry");
	}
	assert.deepEqual(
		deliveries
			.flatMap((delivery) => (delivery.kind === "notice" ? [delivery] : []))
			.sort((left, right) => left.conversation.localeCompare(right.conversation)),
		[
			{ kind: "notice", request: declined, conversation: "2", status: "declined" },
			{ kind: "notice", request: withdrawn, conversation: "3", status: "closed" },
			{ kind: "notice", request: expired, conversation: "4", status: "expired" },
		],
	);
});

test("an explicit generic target needs Participant there, whether on or off the session's path", async (t) => {
	const { w, store, workspace, a, recipient } = await setup(t, undefined, [REVIEWS]);
	const other = await store.makeWorkspace(
		{ workspace: store.pi, kind: TestArea.name, name: "Off-path", input: {}, by: BY },
		context,
	);
	await store.setRole(
		{
			workspace: other,
			party: { kind: "person", person: recipient.person },
			role: "participant",
			source: BY,
			by: BY,
		},
		context,
	);
	const agents = { kind: "agent", session: a } as const;
	await from(w, { kind: "worker", session: a }, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session: a });
		const ancestor = { ...review, workspace, invocation: "21", to: [recipient.person] };
		const offPath = { ...ancestor, workspace: other, invocation: "22" };
		await refused(writes.raise(ancestor, ctx), "forbidden");
		await refused(writes.raise(offPath, ctx), "forbidden");
		await store.setRole({ workspace: other, party: agents, role: "viewer", source: BY, by: BY }, context);
		await refused(writes.raise(offPath, ctx), "forbidden");
		assert.deepEqual(w.rows("requests"), []);

		await store.setRole({ workspace, party: agents, role: "participant", source: BY, by: BY }, context);
		await store.setRole({ workspace: other, party: agents, role: "participant", source: BY, by: BY }, context);
		const [above, across] = await Promise.all([writes.raise(ancestor, ctx), writes.raise(offPath, ctx)]);
		assert.equal(above.status, "open");
		assert.equal(across.status, "open");
		const places = new Map(w.rows("requests").map(({ request, workspace: at }) => [request, at]));
		assert.deepEqual(
			places,
			new Map([
				[above.request, workspace],
				[across.request, other],
			]),
		);
	});
});

test(
	"settlement and a delayed card acknowledge independently with only the allowed reply payload",
	{ timeout: 10_000 },
	async (t) => {
		const releaseCard = Promise.withResolvers<void>();
		const deliveries: SessionRequestDelivery[] = [];
		const { w, a, respond } = await setup(
			t,
			deliveryFacet(async (delivery) => {
				deliveries.push(delivery);
				if (delivery.kind === "raised") await releaseCard.promise;
				return { kind: "delivered", entry: delivery.kind === "raised" ? "committed card" : "committed reply" };
			}),
		);
		try {
			const worker = { kind: "worker", session: a } as const;
			const { request } = await from(w, worker, async (ctx) => {
				const writes = await ctx.get(SessionRequestWrites, { session: a });
				return writes.raise({ ...ask, input: { question: ask.input.question } }, ctx);
			});
			await eventually(() => assert.deepEqual(deliveries, [{ kind: "raised", request, ...ask.origin }]));
			assert.equal(w.rows("requests")[0]?.entry, null);
			const results = await Promise.allSettled([
				respond(request, "answer"),
				from(w, worker, async (ctx) =>
					(await ctx.get(SessionRequestWrites, { session: a })).withdraw({ request }, ctx),
				),
			]);
			const withdrawal = results[1];
			assert.equal(withdrawal?.status, "fulfilled");
			const status = withdrawal.value.status;
			assert.ok(status === "closed" || status === "resolved");
			await eventually(() => assert.equal(w.rows("requests")[0]?.delivery, "delivered"));
			assert.deepEqual(deliveries.slice(1), [
				{
					kind: "settled",
					request,
					...ask.origin,
					status,
					...(status === "resolved" ? { answer: { text: "Private answer" } } : {}),
				},
			]);
			assert.equal(w.rows("requests")[0]?.entry, null);
			releaseCard.resolve();
			await eventually(() => assert.equal(w.rows("requests")[0]?.entry, "committed card"));
			assert.equal(deliveries.length, 2);
		} finally {
			releaseCard.resolve();
		}
	},
);

test("skips a closure when the asker is archived and sends only status when a request expires", async (t) => {
	const deliveries: SessionRequestDelivery[] = [];
	const { w, store, workspace, a, recipient } = await setup(
		t,
		deliveryFacet(async (delivery) => {
			deliveries.push(delivery);
			return delivery.kind === "raised" ? { kind: "delivered", entry: "stored request entry" } : { kind: "gone" };
		}),
	);
	const { request } = await from(w, { kind: "worker", session: a }, async (ctx) =>
		(await ctx.get(SessionRequestWrites, { session: a })).raise(ask, ctx),
	);
	await eventually(
		() => w.runs(DELIVERY_JOB),
		(runs) => runs === 0,
	);
	const target = { parent: workspace, workspace: a };
	await store.setArchived({ ...target, archived: true }, context);
	assert.equal(w.runs(DELIVERY_JOB), 0);
	await store.setArchived({ ...target, archived: false }, context);
	assert.equal(w.runs(DELIVERY_JOB), 0);
	assert.deepEqual(deliveries, [{ kind: "raised", request, ...ask.origin }]);
	const { outcome, delivery } = await from(w, recipient, async (ctx) =>
		(await ctx.get(Request, { request })).read!({}, ctx),
	);
	assert.partialDeepStrictEqual(outcome, { kind: "closed", why: "asker-gone" });
	assert.equal(delivery, undefined);

	await from(w, { kind: "worker", session: a }, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session: a });
		const history = await ctx.get(SessionRequests, { session: a });
		const next = { ...ask, invocation: "12" };
		const { request } = await writes.raise(next, ctx);
		const { expiresAt } = await history.read({ request }, ctx);
		t.mock.method(Date, "now", () => expiresAt);
		// A successful write prompts the deadline loop to check the clock.
		await writes.raise(next, ctx);
		await eventually(() => assert.equal(w.rows("requests").find((row) => row.request === request)?.delivery, "gone"));
		assert.deepEqual(
			deliveries.filter(({ kind }) => kind === "settled"),
			[{ kind: "settled", request, ...ask.origin, status: "expired" }],
		);
		assert.deepEqual(await writes.withdraw({ request }, ctx), { request, status: "expired" });
	});
});

const DELIVERY_RUNS = `SELECT r.document_id, r.content
	FROM chord_revisions r JOIN chord_documents d ON d.id = r.document_id
	WHERE d.namespace = ? AND d.kind = ?`;

function deliveryRuns(path: string, job = DELIVERY_JOB, namespace = "chord.jobs") {
	using db = new DatabaseSync(path, { readOnly: true });
	return db
		.prepare(DELIVERY_RUNS)
		.all(namespace, job)
		.map(({ content }) => String(content));
}

/** Write the old run definition and answer into a stopped store's real settlement record. */
function writeLegacyJob(path: string, version: 1 | 2, request: RequestId) {
	const old = plugin("pi.things").job("deliver-request", {
		version,
		args: obj({
			session: SessionId,
			delivery: version === 1 ? QuestionDelivery : SessionRequestDelivery,
			...CHAINED,
		}),
		result: obj({}),
		state: RetryState,
		persist: { resume: "rerun" },
	});
	using db = new DatabaseSync(path);
	const key = `settled:${request}`;
	for (const { document_id, content } of db.prepare(DELIVERY_RUNS).all("chord.jobs", DELIVERY_JOB)) {
		const record = JSON.parse(String(content));
		if (record.key !== key) continue;
		const { changes } = db.prepare("UPDATE chord_revisions SET content = ? WHERE document_id = ?").run(
			JSON.stringify({
				...record,
				version,
				fingerprint: old.fingerprint,
				args: { ...record.args, delivery: { ...record.args.delivery, answer: { text: PRIVATE_ANSWER } } },
			}),
			document_id!,
		);
		assert.equal(changes, 1);
		assert.equal(
			db
				.prepare(`UPDATE chord_documents SET kind = ? WHERE id = ? OR
					(namespace = 'chord.job-states' AND kind = ? AND key = (SELECT key FROM chord_documents WHERE id = ?))`)
				.run(LEGACY_DELIVERY_JOB, document_id!, DELIVERY_JOB, document_id!).changes,
			2,
			"move both the legacy run and its retry state",
		);
		return;
	}
	assert.fail(`no stored job with key ${key}`);
}

for (const version of [1, 2] as const) {
	test(`rewrites a v${version} Question job on reopen while its bridge is missing`, { timeout: 15_000 }, async (t) => {
		const { w, a, respond } = await setup(
			t,
			defineFacet(() => {}),
		);
		const { request } = await from(w, { kind: "worker", session: a }, async (ctx) =>
			(await ctx.get(SessionRequestWrites, { session: a })).raise(
				{ ...ask, input: { question: "Legacy ask?" } },
				ctx,
			),
		);
		await respond(request, "answer");
		await w.stop(context);
		writeLegacyJob(w.path, version, request);
		assert.match(deliveryRuns(w.path, LEGACY_DELIVERY_JOB).join("\n"), /Private answer/);

		const reopened = await world(context, [{ name: BRIDGE, facet: defineFacet(() => {}) }], { at: w.path });
		t.after(() => reopened.close(context));
		await thingsStore(reopened.host, context);
		await eventually(() => {
			assert.deepEqual(
				deliveryRuns(reopened.path, LEGACY_DELIVERY_JOB),
				[],
				"no legacy copy remains without the bridge",
			);
			assert.deepEqual(deliveryRuns(reopened.path, LEGACY_DELIVERY_JOB, "chord.job-states"), []);
			const stored = deliveryRuns(reopened.path);
			assert.doesNotMatch(stored.join("\n"), /Private answer/);
			const settlements = stored.map((text) => JSON.parse(text)).filter(({ key }) => key === `settled:${request}`);
			assert.partialDeepStrictEqual(settlements, [
				{ version: 2, args: { delivery: { request, kind: "settled", status: "resolved" } } },
			]);
		});

		const delivered: SessionRequestDelivery[] = [];
		await reopened.reload(
			BRIDGE,
			context,
			deliveryFacet(async (delivery) => {
				delivered.push(delivery);
				return { kind: "delivered", entry: "committed" };
			}),
		);
		await eventually(() => assert.equal(reopened.runs(DELIVERY_JOB), 0));
		assert.deepEqual(
			delivered.filter(({ kind }) => kind === "settled"),
			[{ kind: "settled", request, ...ask.origin, status: "resolved", answer: { text: PRIVATE_ANSWER } }],
		);
	});
}

for (const failure of ["throws", "rejects"] as const) {
	test(
		`a Question bridge that ${failure} cannot persist the answer in its retry state`,
		{ timeout: 10_000 },
		async (t) => {
			const { w, a, respond } = await setup(
				t,
				deliveryFacet((delivery) => {
					if (delivery.kind !== "settled") return Promise.resolve({ kind: "delivered", entry: "committed" });
					const error = new Error(JSON.stringify(delivery));
					if (failure === "throws") throw error;
					return Promise.reject(error);
				}),
			);
			const { request } = await from(w, { kind: "worker", session: a }, async (ctx) =>
				(await ctx.get(SessionRequestWrites, { session: a })).raise({ ...ask, input: { question: "Retry?" } }, ctx),
			);
			await respond(request, "answer");
			await eventually(() => {
				const states = deliveryRuns(w.path, DELIVERY_JOB, "chord.job-states").join("\n");
				assert.match(states, /Question reply placement failed/);
				assert.doesNotMatch(states, /Private answer/);
			});
		},
	);
}

test(
	"a bridge restored after the asking session's removal receives no old deliveries",
	{ timeout: 10_000 },
	async (t) => {
		const firstCheck = Promise.withResolvers<void>();
		const pending = RequestStore.prototype.deliveryPending;
		t.mock.method(
			RequestStore.prototype,
			"deliveryPending",
			async function (this: RequestStore, ...args: Parameters<typeof pending>) {
				const current = await pending.apply(this, args);
				if (current && args[1].kind === "settled") firstCheck.resolve();
				return current;
			},
		);
		const { w, store, workspace, a, respond } = await setup(
			t,
			defineFacet(() => {}),
		);
		const worker = { kind: "worker", session: a } as const;
		const { request } = await from(w, worker, async (ctx) =>
			(await ctx.get(SessionRequestWrites, { session: a })).raise(
				{ ...ask, input: { question: ask.input.question } },
				ctx,
			),
		);
		assert.ok(await respond(request, "answer"));
		// The reply's job has read the request and is now waiting for the missing bridge.
		await awaitWithContext(firstCheck.promise, withAbortSignal(t.signal, context));
		assert.equal(w.rows("requests")[0]?.delivery, "pending");
		const pendingRuns = deliveryRuns(w.path).join("\n");
		assert.match(pendingRuns, new RegExp(`settled:${request}`), "the reply really is queued on disk");
		assert.doesNotMatch(pendingRuns, /Private answer/, "persisted delivery jobs carry no reply text");
		// The session's removal takes its requests (a closed request has no other end).
		await store.removeWorkspace({ parent: workspace, workspace: a }, context);
		await eventually(
			() => w.rows("requests"),
			(rows) => rows.length === 0,
		);
		assert.doesNotMatch(
			deliveryRuns(w.path).join("\n"),
			/Private answer/,
			"the removal leaves no answer in pending jobs",
		);

		const deliveries: SessionRequestDelivery[] = [];
		await w.reload(
			BRIDGE,
			context,
			deliveryFacet(async (delivery) => {
				deliveries.push(delivery);
				return { kind: "delivered", entry: "stored request entry" };
			}),
		);
		await eventually(
			() => w.runs(DELIVERY_JOB),
			(runs) => runs === 0,
		);
		assert.deepEqual(deliveries, [], "only a request still there when the bridge returns may be sent");
	},
);

test("an archived asking session's removal deletes its requests elsewhere and moves their recipients' Inbox", async (t) => {
	const { w, store, workspace, a, recipient, raise, respond } = await setup(t);
	// Asked by session a, living in its place, which stays: the recipient keeps reading it until a goes.
	const asked = await raise(a);
	await respond(asked, "decline");
	// A newer request of the recipient's that stays: the deleted one's is not their newest revision.
	await raise();
	await from(w, recipient, async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			const listed = async () =>
				(await inbox.page({ closed: true, limit: 10 }, ctx)).rows.some((row) => row.request === asked);
			assert.ok(await listed());
			// Archived first: its clearing then changes no live line, so only the deletion itself tells the Inbox.
			await store.setArchived({ parent: workspace, workspace: a, archived: true }, context);
			assert.ok(await listed(), "an archive keeps it");
			await store.removeWorkspace({ parent: workspace, workspace: a }, context);
			for (;;) {
				const revision = inbox.revision.value;
				if (!(await listed())) break;
				await until(inbox.revision, (value) => value !== revision, within("the asker's request deleted", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
	// A request asked from the removed session would outlive the removal meant to take it.
	await refused(raise(a), "invalid", "requestSessionUnavailable");
});

test("only the asking worker can read status and page its open and settled requests", async (t) => {
	const { w, a, b, recipient, raise, respond } = await setup(t);
	const start = epochNow();
	let now = start;
	t.mock.method(Date, "now", () => now);
	const oldest = await raise(a);
	const newer = await raise(a);
	const open = await raise(a);
	const newest = await raise(a);
	const foreign = await raise(b);
	const plugin = await raise();
	const latestOpen = await raise(a);
	now = epochPlus(start, 10);
	await respond(newer, "decline");
	const declinedAt = now;
	now = epochPlus(start, 20);
	await respond(newest, "answer");
	await respond(oldest, "answer");
	await respond(foreign, "answer");
	const resolvedAt = now;
	for (const principal of [recipient, { kind: "server" }] as const) {
		await from(w, principal, async (ctx) => {
			await assert.rejects(() => ctx.get(SessionRequests, { session: a }), denied);
			await assert.rejects(() => ctx.get(SessionRequestWrites, { session: a }), denied);
		});
	}
	await from(w, { kind: "worker", session: a }, async (ctx) => {
		await assert.rejects(
			() => ctx.get(SessionRequests, { session: b }),
			denied,
			"a worker cannot hold another session",
		);
		const requests = await ctx.get(SessionRequests, { session: a });
		for (const request of [foreign, plugin, missing]) {
			await assert.rejects(
				() => requests.read({ request }, ctx),
				notGiven,
				"another session's request looks missing",
			);
		}
		const view = (request: RequestId, status: "open" | "resolved" | "declined", closedAt?: typeof start) => ({
			request,
			type: Question.name,
			status,
			raisedAt: start,
			expiresAt: epochPlus(start, HOUR),
			...(closedAt === undefined ? {} : { closedAt }),
		});
		for (const [closed, expected] of [
			[false, [view(latestOpen, "open"), view(open, "open")]],
			[
				true,
				[
					view(newest, "resolved", resolvedAt),
					view(oldest, "resolved", resolvedAt),
					view(newer, "declined", declinedAt),
				],
			],
		] as const) {
			let after: string | undefined;
			for (const [index, row] of expected.entries()) {
				const page = await requests.page({ closed, limit: 1, ...(after === undefined ? {} : { after }) }, ctx);
				assert.deepEqual(
					page.rows,
					[row],
					"the page is scoped by asking session, newest first, with no private fields",
				);
				assert.deepEqual(await requests.read({ request: row.request }, ctx), row);
				assert.equal(
					page.next !== undefined,
					index < expected.length - 1,
					"only a page with another row has a cursor",
				);
				after = page.next;
			}
		}
		await assert.rejects(
			() => requests.page({ closed: false, limit: 0 }, ctx),
			(error) => isChordError(error, "invalid"),
		);
		await assert.rejects(
			() => requests.page({ closed: true, limit: 101 }, ctx),
			(error) => isChordError(error, "invalid"),
		);
		await assert.rejects(
			() => requests.page({ closed: true, limit: 1, after: "not-a-cursor" }, ctx),
			(error) => isChordError(error, "invalid"),
		);
	});
});
