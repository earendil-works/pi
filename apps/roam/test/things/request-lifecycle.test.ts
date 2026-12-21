// Request settlement through the real store and Inbox: decline, withdraw, place loss and recipient removal, expiry and
// retention, and the raiser's server code following the outcome.
// The ordinary cases share a world; clock cases reopen stores of their own.

import assert from "node:assert/strict";
import { after, before, describe, it, type TestContext } from "node:test";
import {
	AllPeople,
	bool,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	int,
	obj,
	type PiRoamPrincipal,
	plugin,
	Question,
	type Reference,
	Request,
	type RequestId,
	RequestInbox,
	type Rung,
	type Source,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { People, RequestOutcomeOf, raiseAsServer, serveRequestTypes, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, refused, type TestThings, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { custom, majority } from "../../src/things/request-rules.ts";
import { Board, TestArea } from "./kinds.ts";
import { personsRemovedStub, type World, world } from "./world.ts";

type Person = Extract<PiRoamPrincipal, { kind: "person" }>;

const source = { kind: "plugin", plugin: ids.plugin("test.request-lifecycle") } as const;
const Poll = plugin(source.plugin).request("poll", {
	version: 1,
	input: obj({}),
	answer: obj({ vote: bool() }),
	answeredBy: { atLeast: "participant" },
	resolve: majority("vote"),
});
const AtDeadline = plugin(source.plugin).request("at-deadline", {
	version: 1,
	input: obj({}),
	answer: obj({ vote: bool() }),
	answeredBy: { atLeast: "participant" },
	resolve: custom(
		({ expired, responses }) =>
			expired ? { votes: responses.filter(({ kind }) => kind === "answer").length } : undefined,
		obj({ votes: int() }),
	),
});
const why = "Release ready";
const question = { question: "Ship now?" };
const polls = { name: source.plugin, facet: defineFacet((_host, self) => serveRequestTypes(self, [Poll, AtDeadline])) };
const DAY = 24 * 60 * 60 * 1000;
const CLOSED_PAGE = { closed: true, limit: 10 };
let w: World;
let store: TestThings;
let things: Reference<typeof Things>;

before(async () => {
	w = await world(context, [polls, personsRemovedStub().plugin]);
	store = await thingsStore(w.host, context);
	things = await w.host.get(Things, {}, context);
});

after(() => w?.close(context));

function place(store: TestThings, name: string, parent = store.pi): Promise<WorkspaceId> {
	return store.makeWorkspace({ workspace: parent, kind: TestArea.name, name, input: {}, by: source }, context);
}

async function person(
	store: TestThings,
	workspace: WorkspaceId,
	name: string,
	role: Rung = "participant",
	madeBy = source,
): Promise<Person> {
	const party = { kind: "person", person: await store.createPerson({ name, madeBy }, context) } as const;
	await store.setRole({ workspace, party, role, source: madeBy, by: madeBy }, context);
	return { ...party, name };
}

function requestAs<T>(
	w: World,
	principal: Person,
	request: RequestId,
	act: (ref: Reference<typeof Request>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return w.host.root(async (ctx) => act(await ctx.get(Request, { request }), ctx), context, { principal });
}

function read(w: World, principal: Person, request: RequestId) {
	return requestAs(w, principal, request, (ref, ctx) => ref.read!({}, ctx));
}

async function askQuestion(
	things: Reference<typeof Things>,
	workspace: WorkspaceId,
	by: Source = source,
): Promise<RequestId> {
	const { request, status } = await raiseAsServer(things, Question, { workspace, by, input: question, why }, context);
	assert.equal(status, "open");
	return request;
}

function voteYes(w: World, principal: Person, request: RequestId) {
	return requestAs(w, principal, request, (ref, ctx) => ref.answer!({ answer: { vote: true } }, ctx));
}

function closedInInbox(principal: Person, request: RequestId) {
	return w.host.root(
		async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			assert.equal(await inbox.count({}, ctx), 0);
			assert.deepEqual((await inbox.page({ closed: false, limit: 10 }, ctx)).rows, []);
			const { rows } = await inbox.page(CLOSED_PAGE, ctx);
			assert.equal(rows.length, 1);
			const [row] = rows;
			assert.ok(row);
			assert.equal(row.request, request);
			assert.equal(row.canAnswer, false);
			return row;
		},
		context,
		{ principal },
	);
}

describe("settling a request", () => {
	it("closes a first-response Question on decline, not as an answer", async () => {
		const workspace = await place(store, "First response");
		const ada = await person(store, workspace, "Ada");
		const bo = await person(store, workspace, "Bo");
		const request = await askQuestion(things, workspace);
		assert.equal((await read(w, bo, request)).canAnswer, true);

		const reason = "Not mine to decide";
		await requestAs(w, ada, request, (ref, ctx) => ref.decline!({ why: reason }, ctx));
		const row = await closedInInbox(bo, request);
		assert.equal(row.answered, 0);
		assert.equal(row.declined, 1);
		assert.partialDeepStrictEqual(row.outcome, { kind: "declined", request, by: ada.person, why: reason });
		await requestAs(w, bo, request, async (ref, ctx) => {
			await refused(ref.answer!({ answer: { text: "Yes" } }, ctx), "invalid");
			await refused(ref.decline!({}, ctx), "invalid");
			assert.deepEqual((await ref.read!({}, ctx)).outcome, row.outcome);
		});
	});

	it("lets only the asker withdraw and keeps the original outcome on retry", async () => {
		const workspace = await place(store, "Withdraw");
		const asker = await person(store, workspace, "Asker", "viewer");
		const ada = await person(store, workspace, "Ada");
		const request = await askQuestion(things, workspace, { kind: "person", person: asker.person });
		await requestAs(w, ada, request, async (ref, ctx) => {
			assert.equal(ref.withdraw, undefined);
			assert.equal((await ref.read!({}, ctx)).canWithdraw, false);
		});

		await requestAs(w, asker, request, async (ref, ctx) => {
			assert.equal(ref.answer, undefined);
			assert.equal(ref.decline, undefined);
			assert.equal((await ref.read!({}, ctx)).canWithdraw, true);
			assert.ok(ref.withdraw);
			const first = await ref.withdraw({}, ctx);
			const settled = await ref.read!({}, ctx);
			assert.deepEqual(settled.outcome, first);
			assert.partialDeepStrictEqual(first, { kind: "closed", request, why: "withdrawn" });
			assert.equal(settled.canWithdraw, false);
			const inbox = await ctx.get(RequestInbox, {});
			const revision = inbox.revision.value;
			assert.deepEqual(await ref.withdraw({}, ctx), first);
			assert.equal(inbox.revision.value, revision, "a retry does not change the Inbox");
			assert.deepEqual((await ref.read!({}, ctx)).outcome, settled.outcome);
		});
		assert.partialDeepStrictEqual((await closedInInbox(ada, request)).outcome, { kind: "closed", why: "withdrawn" });
	});

	it("refuses request writes during a Pi restore without closing the request", async () => {
		const workspace = await place(store, "Restore gate");
		const asker = await person(store, workspace, "Asker", "viewer");
		const ada = await person(store, workspace, "Ada");
		const request = await askQuestion(things, workspace, { kind: "person", person: asker.person });
		const { restore } = await things.beginRestore({ kind: Board.name }, context);
		try {
			await refused(
				raiseAsServer(things, Question, { workspace, by: source, input: question, why }, context),
				"unavailable",
				"restoreInProgress",
			);
			await requestAs(w, ada, request, async (ref, ctx) => {
				await refused(ref.answer!({ answer: { text: "Yes" } }, ctx), "unavailable", "restoreInProgress");
				await refused(ref.decline!({}, ctx), "unavailable", "restoreInProgress");
				assert.equal((await ref.read!({}, ctx)).outcome, null);
			});
			await refused(
				requestAs(w, asker, request, (ref, ctx) => ref.withdraw!({}, ctx)),
				"unavailable",
				"restoreInProgress",
			);
		} finally {
			await things.endRestore({ restore }, context);
		}
		const outcome = await requestAs(w, asker, request, (ref, ctx) => ref.withdraw!({}, ctx));
		assert.partialDeepStrictEqual(outcome, { kind: "closed", why: "withdrawn" });
	});
});

/** Request `request`'s outcome as server code holds it, once `ready` takes it. */
function outcomeOf(w: World, request: RequestId, ready: (outcome: FollowedOutcome) => boolean) {
	return w.host.root(async (ctx) => {
		const ref = await ctx.get(RequestOutcomeOf, { request });
		(await ref.outcome.watch(ctx)).start(async () => {});
		return (await until(ref.outcome, ready, within(`request ${request}'s outcome`, ctx)))!;
	}, context);
}

type FollowedOutcome = Reference<typeof RequestOutcomeOf>["outcome"]["value"];

describe("server code following a request", () => {
	it("reads it open, then settled with the outcome people see", async () => {
		const workspace = await place(store, "Followed");
		const ada = await person(store, workspace, "Ada");
		const bo = await person(store, workspace, "Bo");
		const { request } = await raiseAsServer(things, Poll, { workspace, by: source, input: {}, why }, context);
		await w.host.root(async (ctx) => {
			const ref = await ctx.get(RequestOutcomeOf, { request });
			(await ref.outcome.watch(ctx)).start(async () => {});
			assert.deepEqual(ref.outcome.value, { kind: "open" });
			await voteYes(w, ada, request);
			assert.deepEqual(ref.outcome.value, { kind: "open" }, "a vote that settles nothing");
			await voteYes(w, bo, request);
			const settled = await until(ref.outcome, ({ kind }) => kind !== "open", within("the poll settled", ctx));
			assert.deepEqual(settled, (await read(w, ada, request)).outcome);
			assert.partialDeepStrictEqual(settled, { kind: "resolved", result: { value: true, count: 2 } });
		}, context);
	});

	it("gives a holder that comes after the settlement the outcome at once", async () => {
		const workspace = await place(store, "Held late");
		const ada = await person(store, workspace, "Ada");
		const request = await askQuestion(things, workspace);
		const declined = await requestAs(w, ada, request, (ref, ctx) => ref.decline!({}, ctx));
		assert.deepEqual(await outcomeOf(w, request, () => true), declined);
	});

	it("reads a request that never was as gone", async () => {
		// An id no request has: the params take any text.
		assert.deepEqual(await outcomeOf(w, "never-raised" as RequestId, () => true), { kind: "gone" });
	});
});

describe("request place loss", () => {
	it("closes a descendant's request on ancestor archive and does not reopen it on restore", async () => {
		const ancestor = await place(store, "Archived release");
		const workspace = await place(store, "Deploy", ancestor);
		const ada = await person(store, workspace, "Ada");
		const request = await askQuestion(things, workspace);
		assert.equal((await read(w, ada, request)).canAnswer, true);

		const target = { parent: store.pi, workspace: ancestor };
		assert.deepEqual(await store.setArchived({ ...target, archived: true }, context), { archived: true });
		const { outcome } = await closedInInbox(ada, request);
		assert.partialDeepStrictEqual(outcome, { kind: "closed", request, why: "place-gone" });

		assert.deepEqual(await store.setArchived({ ...target, archived: false }, context), { archived: false });
		const restored = await closedInInbox(ada, request);
		assert.deepEqual(restored.outcome, outcome);
	});

	it("deletes a closed request with its workspace's removal, and moves a held Inbox", async () => {
		const workspace = await place(store, "Removed with its requests");
		const ada = await person(store, workspace, "Ada");
		const request = await askQuestion(things, workspace);
		await requestAs(w, ada, request, (ref, ctx) => ref.decline!({}, ctx));
		// A newer request of Ada's that stays: her Inbox's newest revision is not the deleted one's.
		const elsewhere = await place(store, "Kept apart");
		await store.setRole(
			{
				workspace: elsewhere,
				party: { kind: "person", person: ada.person },
				role: "participant",
				source,
				by: source,
			},
			context,
		);
		await askQuestion(things, elsewhere);
		await w.host.root(
			async (ctx) => {
				const inbox = await ctx.get(RequestInbox, {});
				const watching = await inbox.revision.watch(ctx);
				try {
					const listed = async () =>
						(await inbox.page(CLOSED_PAGE, ctx)).rows.some((row) => row.request === request);
					assert.ok(await listed());
					await store.removeWorkspace({ parent: store.pi, workspace }, context);
					// The removal's sweep deletes it after the cut: each change of the Inbox read again until it is gone.
					for (;;) {
						const revision = inbox.revision.value;
						if (!(await listed())) break;
						await until(inbox.revision, (value) => value !== revision, within("the Inbox told", ctx));
					}
				} finally {
					await watching.stop();
				}
			},
			context,
			{ principal: ada },
		);
		assert.deepEqual(await outcomeOf(w, request, ({ kind }) => kind === "gone"), { kind: "gone" });
	});

	it("deletes a descendant's open request when the subtree is removed", async () => {
		const ancestor = await place(store, "Removed release");
		const workspace = await place(store, "Deploy", ancestor);
		const ada = await person(store, workspace, "Ada");
		const request = await askQuestion(things, workspace);
		assert.equal((await read(w, ada, request)).canAnswer, true);

		await store.removeWorkspace({ parent: store.pi, workspace: ancestor }, context);
		assert.deepEqual(await outcomeOf(w, request, ({ kind }) => kind === "gone"), { kind: "gone" });
		await refused(read(w, ada, request), "forbidden");
	});
});

describe("request electorate after person removal", () => {
	it("keeps the original majority threshold after a person is removed", async () => {
		const workspace = await place(store, "One removed");
		const ada = await person(store, workspace, "Ada");
		const bo = await person(store, workspace, "Bo");
		const cy = await person(store, workspace, "Cy");
		const dee = await person(store, workspace, "Dee");
		const { request } = await raiseAsServer(things, Poll, { workspace, by: source, input: {}, why }, context);
		const people = await w.host.get(People, {}, context);
		const owner: Person = { kind: "person", ...(await people.owner({}, context)) };
		await w.host.root(
			async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person: dee.person }, ctx),
			context,
			{ principal: owner },
		);

		await refused(read(w, dee, request), "forbidden");
		await voteYes(w, ada, request);
		await voteYes(w, bo, request);
		assert.partialDeepStrictEqual(await read(w, cy, request), { eligible: 4, answered: 2, outcome: null });
		await voteYes(w, cy, request);
		assert.partialDeepStrictEqual((await closedInInbox(ada, request)).outcome, {
			kind: "resolved",
			result: { value: true, count: 3 },
		});
	});

	it("settles with no majority when two recipients are removed in the same commit", async () => {
		const workspace = await place(store, "Two removed");
		const temporary = { kind: "plugin", plugin: ids.plugin("test.temporary-directory") } as const;
		const ada = await person(store, workspace, "Ada");
		const bo = await person(store, workspace, "Bo");
		const cy = await person(store, workspace, "Cy", "participant", temporary);
		const dee = await person(store, workspace, "Dee", "participant", temporary);
		const { request } = await raiseAsServer(things, Poll, { workspace, by: source, input: {}, why }, context);
		await voteYes(w, ada, request);
		await voteYes(w, bo, request);
		assert.partialDeepStrictEqual(await read(w, ada, request), { eligible: 4, answered: 2, outcome: null });

		await store.deleteEverythingFrom({ source: temporary }, context);
		assert.equal(await store.person(cy.person, context), undefined);
		assert.equal(await store.person(dee.person, context), undefined);
		assert.partialDeepStrictEqual(await closedInInbox(ada, request), {
			eligible: 4,
			answered: 2,
			outcome: { kind: "resolved", result: { value: null } },
		});
	});
});

describe("request deadlines after restart", () => {
	it("catches up at the deadline after reopening, preserving votes and giving custom rules a final decision", async (t) => {
		const { first, store, things, reopen } = await persistedWorld(t);
		const workspace = await place(store, "Poll expiry");
		const ada = await person(store, workspace, "Ada");
		const bo = await person(store, workspace, "Bo");
		const { request } = await raiseAsServer(
			things,
			Poll,
			{ workspace, by: source, input: {}, why, lasts: DAY },
			context,
		);
		assert.equal(await voteYes(first, ada, request), null);
		const open = await read(first, bo, request);
		assert.equal(open.outcome, null);
		assert.equal(open.expiresAt - open.raisedAt, DAY);
		const custom = await raiseAsServer(
			things,
			AtDeadline,
			{ workspace, by: source, input: {}, why, lasts: DAY },
			context,
		);
		assert.equal(await voteYes(first, ada, custom.request), null);
		assert.equal((await read(first, bo, custom.request)).expiresAt, open.expiresAt);

		const restarted = await reopen(open.expiresAt);
		await restarted.host.root(
			async (ctx) => {
				const inbox = await ctx.get(RequestInbox, {});
				const watching = await inbox.revision.watch(ctx);
				try {
					for (;;) {
						const revision = inbox.revision.value;
						const { rows } = await inbox.page(CLOSED_PAGE, ctx);
						if (rows.length < 2) {
							await until(
								inbox.revision,
								(value) => value !== revision,
								within("expired requests in Inbox", ctx),
							);
							continue;
						}
						const answers = [{ person: ada.person, answer: { vote: true } }];
						assert.equal(rows.length, 2);
						assert.partialDeepStrictEqual(
							rows.find((row) => row.request === request),
							{
								outcome: { kind: "expired", at: open.expiresAt, answers },
								canAnswer: false,
							},
						);
						assert.partialDeepStrictEqual(
							rows.find((row) => row.request === custom.request),
							{
								outcome: { kind: "resolved", at: open.expiresAt, result: { votes: 1 }, answers },
								canAnswer: false,
							},
						);
						assert.equal(await inbox.count({}, ctx), 0);
						assert.deepEqual((await inbox.page({ closed: false, limit: 10 }, ctx)).rows, []);
						return;
					}
				} finally {
					await watching.stop();
				}
			},
			context,
			{ principal: bo },
		);
	});

	it("keeps a closed request long after it closed, for its cards and the Inbox", async (t) => {
		const { first, store, things, reopen } = await persistedWorld(t);
		const workspace = await place(store, "Kept");
		const ada = await person(store, workspace, "Ada");
		const request = await askQuestion(things, workspace);
		const declined = await requestAs(first, ada, request, (ref, ctx) => ref.decline!({}, ctx));
		assert.ok(declined);
		const restarted = await reopen(declined.at + 365 * DAY);
		assert.deepEqual((await read(restarted, ada, request)).outcome, declined);
		assert.deepEqual(await outcomeOf(restarted, request, () => true), declined);
	});
});

async function persistedWorld(t: TestContext) {
	let now = Date.UTC(2025, 0, 1);
	t.mock.method(Date, "now", () => now);
	const first = await world(context, [polls]);
	let restarted: World | undefined;
	t.after(async () => {
		try {
			await restarted?.close(context);
		} finally {
			await first.close(context);
		}
	});
	return {
		first,
		store: await thingsStore(first.host, context),
		things: await first.host.get(Things, {}, context),
		setTime: (at: number) => {
			now = at;
		},
		reopen: async (at: number) => {
			await first.stop(context);
			now = at;
			restarted = await world(context, [polls], { at: first.path });
			return restarted;
		},
	};
}
