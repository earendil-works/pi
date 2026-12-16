// The real Inbox on persisted requests: membership, expiry, visibility, and versioned reads. Each case opens its own store.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { type TestContext, test } from "node:test";
import { OwnerTable } from "@earendil-works/chord";
import {
	type ColumnsOf,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	epochNow,
	epochPlus,
	isChordError,
	NO_TIME,
	obj,
	oneOf,
	type P4Principal,
	type PersonId,
	type PluginFacet,
	plugin,
	Request,
	type RequestId,
	RequestInbox,
	type RowOf,
	sessionOf,
	str,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	raiseAsServer,
	serveRequestTypes,
	Things,
	WorkerRunners,
	WorkerRunnerWraps,
} from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { builtInPlugin, ids, pluginFacet, within } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_WORKSPACE, sourceKey } from "../../src/things/contract.ts";
import { majority } from "../../src/things/request-rules.ts";
import { RequestAddressees, Requests } from "../../src/things/request-tables.ts";
import type { RequestType } from "../../src/things/request-type.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const requests = plugin("test.inbox");
const by = { kind: "plugin", plugin: ids.plugin("test.inbox") } as const;
const Question = requests.request("question", {
	version: 1,
	input: obj({ text: str() }),
	answer: obj({ text: str() }),
	answeredBy: { atLeast: "participant" },
	resolve: majority("text"),
	tally: "after-answer",
	describe: ({ text }) => text,
});
const QuestionV2 = requests.request("question", {
	version: 2,
	input: obj({ question: str() }),
	answer: obj({ vote: oneOf("Approve", "Reject") }),
	answeredBy: { atLeast: "participant" },
	resolve: majority("vote"),
	describe: ({ question }) => `Current: ${question}`,
	migrate: {
		// These values were written by the fixture's version 1 schemas.
		input: (old) => ({ question: (old as { text: string }).text }),
		answer: (old): { vote: "Approve" | "Reject" } => {
			const { text } = old as { text: string };
			if (text === "Yes") return { vote: "Approve" };
			if (text === "No") return { vote: "Reject" };
			throw new Error("This old response has no equivalent vote.");
		},
		majorityField: () => "vote",
	},
});

function contributor(type: RequestType): PluginFacet<P4Principal> {
	return { name: "test.inbox", facet: defineFacet((_host, self) => serveRequestTypes(self, [type])) };
}

// The sessions plugin looks for runners as p4 serves them; the test host has none.
const NO_WORKERS: PluginFacet<P4Principal> = {
	name: "test.no-workers",
	facet: defineFacet((host) => {
		host.serve(WorkerRunners, { compose: () => undefined });
		host.serve(WorkerRunnerWraps, { compose: () => [] });
	}),
};

type RequestRow = RowOf<ColumnsOf<typeof Requests>>;
type Member = RowOf<ColumnsOf<typeof RequestAddressees>>;
type MemberSeed = Pick<Member, "person"> & Partial<Pick<Member, "eligible" | "reply">>;

function seed(
	path: string,
	workspace: WorkspaceId,
	asks: readonly (readonly [string, Partial<RequestRow>, readonly MemberSeed[]])[],
) {
	const requests = new OwnerTable(Requests, `pi.things.store:${Requests.name}`);
	const recipients = new OwnerTable(RequestAddressees, `pi.things.store:${RequestAddressees.name}`);
	const db = new DatabaseSync(path);
	try {
		const requestPut = db.prepare(requests.sql.put);
		const memberPut = db.prepare(recipients.sql.put);
		const now = epochNow();
		db.exec("BEGIN");
		for (const [id, fields, members] of asks) {
			const request = id as RequestId;
			const row: RequestRow = {
				request,
				workspace,
				session: NO_WORKSPACE,
				attentionAt: workspace,
				type: Question.name,
				version: 1,
				input: { text: "Ship this release?" },
				why: "Ready to ship",
				by,
				byKey: sourceKey(by),
				key: "",
				rule: majority("text"),
				atLeast: "participant",
				tally: "after-answer",
				raisedAt: epochPlus(now, -60_000),
				expiresAt: epochPlus(now, 60 * 60_000),
				closedAt: NO_TIME,
				outcome: null,
				revision: id,
				...fields,
			};
			requestPut.run(...requests.encode(row).params);
			for (const member of members) {
				memberPut.run(
					...recipients.encode({
						request,
						closed: row.closedAt !== NO_TIME,
						revision: row.revision,
						eligible: true,
						reply: null,
						...member,
						...(member.reply == null ? {} : { respondedAt: now }),
					}).params,
				);
			}
		}
		db.exec("COMMIT");
	} finally {
		db.close();
	}
}

async function setup(t: TestContext, more: readonly PluginFacet<P4Principal>[] = []) {
	const first = await world(context, [contributor(Question), ...more]);
	let reopened: World | undefined;
	t.after(async () => {
		try {
			await reopened?.close(context);
		} finally {
			await first.close(context);
		}
	});
	const store = await first.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const place = await store.makeWorkspace(
		{ workspace: pi, kind: TestArea.name, name: "Release", input: {}, by },
		context,
	);
	const person = async (name: string) => {
		const person = await store.createPerson({ name, madeBy: by }, context);
		await store.setRole(
			{ workspace: place, party: { kind: "person", person }, role: "participant", source: by, by },
			context,
		);
		return { kind: "person", person, name } as const;
	};
	const ana = await person("Ana");
	const bo = await person("Bo");
	const cy = await person("Cy");
	await eventually(() =>
		assert.equal(first.rows("request-forms").find(({ type }) => type === Question.name)?.version, 1),
	);
	const reopen = async (asks: Parameters<typeof seed>[2], type: RequestType = Question): Promise<World> => {
		await first.stop(context);
		seed(first.path, place, asks);
		reopened = await world(context, [contributor(type), ...more], { at: first.path });
		return reopened;
	};
	return { first, store, pi, place, ana, bo, cy, reopen };
}

const response = (person: PersonId): MemberSeed => ({
	person,
	reply: { kind: "answer", version: 1, value: { text: "Yes" } },
});

function asInbox<A>(w: World, principal: P4Principal, use: (ctx: Ctx<P4Principal>) => Promise<A>) {
	return w.host.root(use, context, { principal });
}

function snapshot(w: World, principal: P4Principal, closed = false, after?: RequestId, limit = 100) {
	return asInbox(w, principal, async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		return {
			...(await inbox.page({ closed, limit, ...(after === undefined ? {} : { after }) }, ctx)),
			count: await inbox.count({}, ctx),
		};
	});
}

async function raiseQuestion(w: World, workspace: WorkspaceId, to?: PersonId[]) {
	const things = await w.host.get(Things, {}, context);
	return raiseAsServer(
		things,
		Question,
		{
			workspace,
			by,
			input: { text: "Ship this release?" },
			why: "Ready to ship",
			...(to === undefined ? {} : { to }),
		},
		context,
	);
}

function answerQuestion(w: World, principal: P4Principal, request: RequestId, text: string) {
	return asInbox(w, principal, async (ctx) => {
		const held = withTicks(await ctx.get(Request, { request }), "respond");
		assert.ok(held);
		return held.answer({ answer: { text } }, ctx);
	});
}

async function upgradeQuestion(w: World) {
	await w.reload("test.inbox", context, contributor(QuestionV2).facet);
	await eventually(() =>
		assert.equal(w.rows("request-forms").find(({ type }) => type === Question.name)?.version, QuestionV2.version),
	);
}

const denied = (error: unknown) => isChordError(error, "forbidden");

test("Inbox pages only the signed-in person's memberships; count is unanswered and actionable", async (t) => {
	const { ana, bo, cy, reopen } = await setup(t);
	const a = { person: ana.person };
	const now = epochNow();
	const deadline = epochPlus(now, 60_000);
	const w = await reopen([
		["6", {}, [{ person: bo.person }]],
		["5", {}, [a, response(bo.person), { person: cy.person }]],
		[
			"4",
			{},
			[
				response(ana.person),
				{ person: bo.person, reply: { kind: "decline", why: "Not ready" } },
				{ person: cy.person },
			],
		],
		[
			"3",
			{ by: { kind: "person", person: ana.person }, byKey: sourceKey({ kind: "person", person: ana.person }) },
			[{ ...a, eligible: false }, { person: bo.person }],
		],
		["2", { expiresAt: deadline }, [a]],
		[
			"1",
			{
				closedAt: now,
				rule: { kind: "first" },
				outcome: { request: "1" as RequestId, at: now, kind: "declined", by: bo.person, why: "Not ready" },
			},
			[
				{ ...a, eligible: false },
				{ person: bo.person, reply: { kind: "decline", why: "Not ready" } },
			],
		],
	]);
	// Keep the row open at the exact deadline while a restore prevents the expiry write.
	const store = await w.host.get(ThingsStore, {}, context);
	await store.beginRestore({ kind: TestArea.name }, context);
	t.mock.method(Date, "now", () => deadline);
	const first = await snapshot(w, ana, false, undefined, 2);
	assert.equal(first.count, 1, "only the unanswered eligible row is actionable");
	assert.deepEqual(
		first.rows.map(({ request }) => request),
		["5", "4"],
	);
	assert.equal(first.next, "4");
	const [waiting, replied] = first.rows;
	assert.equal(waiting?.description, "Ship this release?");
	assert.equal(waiting?.canAnswer, true);
	assert.equal(waiting?.answered, 1, "aggregate progress is visible");
	assert.equal(waiting?.answers, undefined, "individual replies are not yet visible");
	assert.deepEqual(replied?.yourAnswer, { text: "Yes" });
	assert.deepEqual(
		replied?.answers?.map(({ person, answer }) => ({ person, answer })),
		[
			{ person: ana.person, answer: { text: "Yes" } },
			{ person: bo.person, answer: null },
		].sort((a, b) => a.person.localeCompare(b.person)),
	);
	const next = await snapshot(w, ana, false, first.next, 2);
	assert.deepEqual(
		next.rows.map(({ request, canAnswer }) => [request, canAnswer]),
		[
			["3", false],
			["2", false],
		],
	);
	assert.equal(next.next, undefined);
	const closed = await snapshot(w, ana, true);
	assert.deepEqual(
		closed.rows.map(({ outcome }) => outcome),
		[{ request: "1", at: now, kind: "declined" }],
	);
	assert.equal(closed.rows[0]?.answers, undefined);
	assert.equal(closed.rows[0]?.canAnswer, false);
	assert.deepEqual((await snapshot(w, bo, true)).rows[0]?.outcome, {
		request: "1",
		at: now,
		kind: "declined",
		by: bo.person,
		why: "Not ready",
	});
	assert.deepEqual(
		(await snapshot(w, bo, false, undefined, 1)).rows.map(({ request }) => request),
		["6"],
	);
	assert.deepEqual(
		await snapshot(w, { kind: "person", name: "No memberships", person: ids.person("no-memberships") }),
		{ rows: [], count: 0 },
	);
	await assert.rejects(snapshot(w, { kind: "server" }), denied);
	await assert.rejects(snapshot(w, { kind: "worker", session: ids.session("worker") }), denied);
});

test("losing only transcript read hides the Inbox link; demotion in the asking place changes count", async (t) => {
	const sessions = await pluginFacet(builtInPlugin("sessions"), "server", context);
	const { ana, store, pi, place, reopen } = await setup(t, [NO_WORKERS, sessions]);
	const party = { kind: "person", person: ana.person } as const;
	const session = sessionOf(
		await store.makeWorkspace(
			{ workspace: pi, kind: SessionWorkspace.name, name: "Ship", input: { shared: false }, by },
			context,
		),
	);
	await store.setRole({ workspace: session, party, role: "viewer", source: by, by }, context);
	const w = await reopen([
		[
			"1",
			{
				session,
				by: { kind: "agent", session },
				byKey: sourceKey({ kind: "agent", session }),
				origin: { conversation: "2", toolCall: "call-2", task: "3" },
				entry: "4",
				ancestors: ["1"],
			},
			[{ person: ana.person }],
		],
	]);
	const reopened = await w.host.get(ThingsStore, {}, context);
	const agent = (await reopened.places.here.page({ workspace: session }, 1, context)).items[0]!.thing;
	await asInbox(w, ana, async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const page = () => inbox.page({ closed: false, limit: 10 }, ctx);
		const before = inbox.revision.value;
		assert.notEqual(before, "");
		assert.deepEqual((await page()).rows[0]?.conversation, {
			session,
			key: "2",
			toolCall: "call-2",
			entry: "4",
			ancestors: ["1"],
		});
		assert.equal(await inbox.count({}, ctx), 1);

		await reopened.setRole({ workspace: session, thing: agent, party, role: "none", source: by, by }, context);
		const noTranscript = await until(
			inbox.revision,
			(value) => value !== before,
			within("Inbox transcript permission changed", ctx),
		);
		const [row] = (await page()).rows;
		assert.equal(row?.request, "1");
		assert.equal(row?.conversation, undefined, "no conversation link without transcript read");
		assert.equal(row?.asker, "Agent");
		assert.equal(row?.canAnswer, true);
		assert.equal(await inbox.count({}, ctx), 1);

		await reopened.setRole({ workspace: place, party, role: "viewer", source: by, by }, context);
		await until(inbox.revision, (value) => value !== noTranscript, within("Inbox response permission changed", ctx));
		assert.equal((await page()).rows[0]?.canAnswer, false);
		assert.equal(await inbox.count({}, ctx), 0);
	});
	assert.deepEqual(w.errors, []);
});

test("Inbox reads migrate older inputs, replies and majority fields without rewriting storage", async (t) => {
	const { ana, bo, cy, reopen } = await setup(t);
	const w = await reopen(
		[["1", {}, [response(ana.person), { person: bo.person }, { person: cy.person }]]],
		QuestionV2,
	);
	const before = w.rows("requests");
	const replies = w.rows("request-addressees");
	const {
		rows: [row],
	} = await snapshot(w, ana);
	assert.equal(row?.available, true);
	assert.deepEqual(row?.input, { question: "Ship this release?" });
	assert.equal(row?.description, "Current: Ship this release?");
	assert.deepEqual(row?.rule, majority("vote"));
	assert.deepEqual(row?.yourAnswer, { vote: "Approve" });
	assert.deepEqual(row?.answers?.[0]?.answer, { vote: "Approve" });
	assert.equal((await snapshot(w, bo)).count, 1);
	assert.deepEqual(w.rows("requests"), before);
	assert.deepEqual(w.rows("request-addressees"), replies);

	const reported = t.mock.method(console, "error", () => {});
	const readWrongInput = t.mock.fn(() => ({ text: "Wrong schema" }));
	const wrong = requests.request("question", {
		version: 2,
		input: obj({ text: str() }),
		answer: obj({ text: str() }),
		answeredBy: { atLeast: "participant" },
		resolve: majority("text"),
		migrate: { input: readWrongInput, answer: () => ({ text: "Wrong schema" }) },
	});
	await eventually(() => assert.equal(w.rows("request-forms").find(({ type }) => type === Question.name)?.version, 2));
	for (const [type, refusals] of [
		[wrong, 1],
		[Question, 2],
	] as const) {
		await w.reload("test.inbox", context, contributor(type).facet);
		await eventually(() =>
			assert.equal(
				reported.mock.calls.filter(({ arguments: [line] }) =>
					String(line).includes("incompatible request declaration"),
				).length,
				refusals,
			),
		);
		const incompatible = await snapshot(w, bo);
		assert.equal(incompatible.count, 0);
		assert.equal(incompatible.rows[0]?.available, false);
		assert.equal(incompatible.rows[0]?.canAnswer, false);
		assert.deepEqual(incompatible.rows[0]?.input, { text: "Ship this release?" });
	}
	assert.equal(readWrongInput.mock.callCount(), 0);
});

test("Inbox migrates individual answers in a settled outcome without changing the historical result", async (t) => {
	const { first: w, place, ana } = await setup(t);
	const { request } = await raiseQuestion(w, place, [ana.person]);
	const outcome = await answerQuestion(w, ana, request, "Yes");
	assert.ok(outcome?.kind === "resolved");
	assert.deepEqual(outcome.result, { value: "Yes", count: 1 });
	assert.deepEqual(
		outcome.answers.map(({ answer }) => answer),
		[{ text: "Yes" }],
	);
	const before = w.rows("requests");
	const replies = w.rows("request-addressees");

	await upgradeQuestion(w);
	const {
		rows: [row],
	} = await snapshot(w, ana, true);
	assert.ok(row?.outcome?.kind === "resolved");
	assert.equal(row.available, true);
	assert.deepEqual(row.outcome.result, outcome.result, "the result records the decision made under version 1");
	assert.deepEqual(
		row.answers?.map(({ person, answer }) => ({ person, answer })),
		[{ person: ana.person, answer: { vote: "Approve" } }],
	);
	assert.deepEqual(row.outcome.answers, row.answers, "the outcome shows the same migrated response as answers");
	await asInbox(w, ana, async (ctx) => {
		const held = withTicks(await ctx.get(Request, { request }), "view");
		assert.ok(held);
		assert.deepEqual(await held.read({}, ctx), row);
	});
	assert.deepEqual(w.rows("requests"), before);
	assert.deepEqual(w.rows("request-addressees"), replies);
});

test("Inbox does not count an open request with an unmigratable saved response as actionable", async (t) => {
	const { first: w, place, ana, bo } = await setup(t);
	const broken = await raiseQuestion(w, place);
	const healthy = await raiseQuestion(w, place);
	assert.equal(await answerQuestion(w, ana, broken.request, "Abstain"), null);
	assert.equal((await snapshot(w, bo)).count, 2);

	await upgradeQuestion(w);
	const { rows, count } = await snapshot(w, bo);
	assert.partialDeepStrictEqual(
		rows.find(({ request }) => request === broken.request),
		{
			available: false,
			canAnswer: false,
		},
	);
	assert.partialDeepStrictEqual(
		rows.find(({ request }) => request === healthy.request),
		{
			available: true,
			canAnswer: true,
		},
	);
	assert.equal(count, 1, "only the request whose stored replies can be read remains actionable");
});
