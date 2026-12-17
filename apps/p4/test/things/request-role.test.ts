// Worker role raises and the real Request answer path. Separate worlds keep permission changes and clocks independent.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	epochPlus,
	isChordError,
	type P4Principal,
	Request,
	type RequestId,
	RequestInbox,
	type Role,
	type Rung,
	type SessionId,
	SessionRequests,
	SessionRequestWrites,
	sessionOf,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { People, raiseAsServer, Things } from "@earendil-works/p4/v1/server";
import { ids, thingsStore } from "@earendil-works/p4/v1/testing";
import { refusalKey } from "../../src/things/messages.ts";
import { REQUEST_RETENTION_MS } from "../../src/things/request-deadlines.ts";
import { AskRole } from "../../src/things/request-role.ts";
import { RoleWrites } from "../../src/things/role-rows.ts";
import { eventually } from "../until.ts";
import { TestArea, TestSession } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY = { kind: "plugin", plugin: ids.plugin("test.request-role") } as const;
const ask = {
	type: AskRole.name,
	why: "Set up the release workspace",
	origin: { conversation: "2", toolCall: "call_role" },
};
const denied = (error: unknown) => isChordError(error, "forbidden");
const invalid = (error: unknown) => isChordError(error, "invalid");
type Person = Extract<P4Principal, { kind: "person" }>;
type Attempt = { readonly invocation: string; readonly origin: typeof ask.origin };

function raiseRole(w: World, session: SessionId, workspace: WorkspaceId, role: Rung, attempt: Attempt) {
	return w.host.root(
		async (ctx) => {
			const writes = await ctx.get(SessionRequestWrites, { session });
			return writes.raise({ ...ask, workspace, input: { role }, ...attempt }, ctx);
		},
		context,
		{ principal: { kind: "worker", session } },
	);
}

async function setup(t: TestContext) {
	const w = await world(context);
	t.after(() => w.close(context));
	const store = await thingsStore(w.host, context);
	const place = (name: string, parent = store.pi) =>
		store.makeWorkspace({ workspace: parent, kind: TestArea.name, name, input: {}, by: BY }, context);
	const parent = await place("Projects");
	const workspace = await place("Release", parent);
	const makeSession = async (name: string) =>
		sessionOf(await store.makeWorkspace({ workspace, kind: TestSession.name, name, input: {}, by: BY }, context));
	const session = await makeSession("Ask for access");
	const worker = { kind: "worker", session } as const;
	const agents = { kind: "agent", session } as const;
	const role = (who: Person, role: Role, at = workspace) =>
		store.setRole(
			{ workspace: at, party: { kind: "person", person: who.person }, role, source: BY, by: BY },
			context,
		);
	const person = async (name: string, rung: Rung = "admin", at = workspace): Promise<Person> => {
		const who = { kind: "person", name, person: await store.createPerson({ name, madeBy: BY }, context) } as const;
		await role(who, rung, at);
		return who;
	};
	const owner: Person = {
		kind: "person",
		...(await (await w.host.get(People, {}, context)).owner({}, context)),
	};
	const as = <T>(principal: P4Principal, fn: (ctx: Ctx<P4Principal>) => Promise<T>) =>
		w.host.root(fn, context, { principal });
	let attempts = 0;
	const raise = (
		at = workspace,
		role: Rung = "editor",
		asking: SessionId = session,
		attempt: Attempt = { invocation: String(++attempts), origin: ask.origin },
	) => raiseRole(w, asking, at, role, attempt);
	const respond = <R>(
		who: Person,
		request: RequestId,
		fn: (held: Awaited<ReturnType<typeof responder>>, ctx: Ctx<P4Principal>) => Promise<R>,
	) => as(who, async (ctx) => fn(await responder(request, ctx), ctx));
	const answer = (who: Person, request: RequestId, at = workspace, role: Rung = "editor") =>
		respond(who, request, (held, ctx) => held.answer({ answer: { workspace: at, role } }, ctx));
	const grants = async () => (await store.rolesOf(agents, context)).filter(({ at }) => at !== session);
	const noGrant = async () => {
		assert.deepEqual(await grants(), [], "no ancestor role was persisted");
		assert.equal((await store.workspace(session, context))?.private, false, "the session still isn't Private");
	};
	const status = (request: RequestId) =>
		as(worker, async (ctx) => (await ctx.get(SessionRequests, { session })).read({ request }, ctx));
	return {
		w,
		store,
		parent,
		workspace,
		session,
		makeSession,
		worker,
		agents,
		owner,
		place,
		person,
		role,
		as,
		raise,
		respond,
		answer,
		grants,
		noGrant,
		status,
	};
}

async function responder(request: RequestId, ctx: Ctx<P4Principal>) {
	const held = withTicks(await ctx.get(Request, { request }), "respond");
	assert.ok(held);
	return held;
}

test("only the worker can hold role raises, and its authenticated session supplies the beneficiary", async (t) => {
	const { w, as, owner, workspace, session, raise, makeSession, answer, store } = await setup(t);
	for (const principal of [owner, { kind: "server" }] as const) {
		await assert.rejects(
			as(principal, (ctx) => ctx.get(SessionRequestWrites, { session })),
			denied,
			"only the worker may raise",
		);
	}
	await assert.rejects(
		raiseAsServer(
			await w.host.get(Things, {}, context),
			AskRole,
			{
				workspace,
				input: { role: "editor" },
				why: ask.why,
				by: { kind: "agent", session },
			},
			context,
		),
		denied,
		"trusted generic raise cannot bypass the worker path",
	);
	const different = await makeSession("Other session");
	const { request } = await raise(workspace, "editor", different);
	await answer(owner, request);
	const originalRoles = await store.rolesOf({ kind: "agent", session }, context);
	assert.deepEqual(
		originalRoles.map(({ at }) => at),
		[session],
	);
	assert.partialDeepStrictEqual(
		(await store.rolesAt(workspace, context)).find(({ party }) => party.kind === "agent"),
		{
			party: { kind: "agent", session: different },
			role: "editor",
		},
	);
});

test("a role raise requires a live strict ancestor, regardless of the role already held", async (t) => {
	const { w, store, session, workspace, parent, agents, place, raise } = await setup(t);
	const unrelated = await place("Elsewhere");
	await store.setRole({ workspace: unrelated, party: agents, role: "participant", source: BY, by: BY }, context);
	await assert.rejects(
		raise(unrelated),
		invalid,
		"off-path role raise is refused even where the agents hold Participant",
	);
	await assert.rejects(raise(session, "admin"), invalid, "the asking session cannot be the target");
	await assert.rejects(raise(workspace, "editor", ids.session("missing")), denied);
	assert.deepEqual(w.rows("requests"), []);
	await store.setRole({ workspace: parent, party: agents, role: "editor", source: BY, by: BY }, context);
	for (const role of ["participant", "editor", "admin"] as const)
		assert.equal((await raise(workspace, role)).status, "open", `can request ${role} while inheriting Editor`);
});

test("role raises do not take explicit recipients", async (t) => {
	const { w, as, worker, workspace, session, person } = await setup(t);
	const ada = await person("An eligible Admin");
	await as(worker, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session });
		await assert.rejects(
			() => writes.raise({ ...ask, workspace, input: { role: "editor" }, invocation: "1", to: [ada.person] }, ctx),
			invalid,
			"a role request cannot override its Admin recipients",
		);
	});
	assert.deepEqual(w.rows("requests"), []);
});

test("role raises require a reason of 1 to 500 characters", async (t) => {
	const { w, as, worker, workspace, session } = await setup(t);
	await as(worker, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session });
		const role = { ...ask, workspace, input: { role: "editor" }, invocation: "1" };
		for (const why of ["", "x".repeat(501)]) {
			await assert.rejects(
				() => writes.raise({ ...role, why }, ctx),
				invalid,
				"a role reason outside its bounds is refused",
			);
		}
		assert.deepEqual(w.rows("requests"), []);
		assert.equal((await writes.raise({ ...role, why: "x".repeat(500) }, ctx)).status, "open");
	});
});

test("pending role asks coalesce by session, workspace and rung, not by attempt; closed requests don't capture new asks", async (t) => {
	const { w, session, workspace, parent, owner, makeSession, raise, respond } = await setup(t);
	const [one, two] = await Promise.all([raise(), raise()]);
	assert.deepEqual(two, one, "concurrent raises for the same tuple share one request");
	assert.equal(w.rows("requests").length, 1);
	assert.equal(w.rows("request-addressees").length, 1);
	assert.notEqual((await raise(workspace, "viewer", session)).request, one.request);
	assert.notEqual((await raise(parent)).request, one.request);
	assert.notEqual((await raise(workspace, "editor", await makeSession("Separate party"))).request, one.request);
	await respond(owner, one.request, (held, ctx) => held.decline({}, ctx));
	assert.notEqual((await raise()).request, one.request, "a decline does not pin the key forever");
});

test("each invocation that created or joined a Role ask recovers its decline after reopening the store", async (t) => {
	const { w, session, workspace, owner, respond } = await setup(t);
	const first = { invocation: "11", origin: ask.origin };
	const joined = { invocation: "12", origin: { ...ask.origin, conversation: "3" } };
	const { request } = await raiseRole(w, session, workspace, "editor", first);
	assert.deepEqual(await raiseRole(w, session, workspace, "editor", joined), { request, status: "open" });
	assert.equal(w.runs("pi.things.place-request"), 2, "each joined conversation keeps its own card job");
	await respond(owner, request, (held, ctx) => held.decline({}, ctx));
	assert.equal(w.runs("pi.things.place-request"), 4, "each joined conversation keeps its own notice job");
	await w.stop(context);
	const reopened = await world(context, [], { at: w.path });
	try {
		const fresh = await raiseRole(reopened, session, workspace, "editor", { ...first, invocation: "13" });
		assert.notEqual(fresh.request, request, "a new invocation can ask after a decline");
		for (const attempt of [first, joined]) {
			assert.deepEqual(
				await raiseRole(reopened, session, workspace, "editor", attempt),
				{ request, status: "declined" },
				"an exact Role retry returns the prior decline instead of joining the replacement",
			);
		}
		assert.equal(reopened.rows("requests").length, 2);
	} finally {
		await reopened.close(context);
	}
});

test("an exact Role retry returns the approval even when the agents now hold the role", async (t) => {
	const { w, session, workspace, owner, answer } = await setup(t);
	const attempt = { invocation: "11", origin: ask.origin };
	const { request } = await raiseRole(w, session, workspace, "editor", attempt);
	assert.equal((await answer(owner, request))?.kind, "resolved");
	assert.deepEqual(await raiseRole(w, session, workspace, "editor", attempt), { request, status: "resolved" });
	const fresh = await raiseRole(w, session, workspace, "editor", { ...attempt, invocation: "12" });
	assert.equal(fresh.status, "open");
	assert.notEqual(fresh.request, request, "a new invocation can ask for the same direct role");
	assert.equal(w.rows("requests").length, 2);
});

test("Role invocation receipts are purged with the request", async (t) => {
	const { w, raise, owner, respond } = await setup(t);
	const { request } = await raise();
	await raise();
	const outcome = await respond(owner, request, (held, ctx) => held.decline({}, ctx));
	assert.ok(outcome);
	assert.equal(w.rows("role-request-invocations").length, 2);
	await w.stop(context);
	t.mock.method(Date, "now", () => epochPlus(outcome.at, REQUEST_RETENTION_MS));
	const reopened = await world(context, [], { at: w.path });
	try {
		await eventually(
			() => reopened.rows("requests"),
			(rows) => rows.length === 0,
		);
		assert.deepEqual(reopened.rows("role-request-invocations"), [], "purge leaves no Role retry links");
		assert.deepEqual(reopened.rows("request-conversations"), [], "purge leaves no delivery destinations");
	} finally {
		await reopened.close(context);
	}
});

test("a role raise replaces an expired pending ask without waiting for the deadline loop", async (t) => {
	const { w, session, workspace, raise, status } = await setup(t);
	const attempt = { invocation: "11", origin: ask.origin };
	const first = await raiseRole(w, session, workspace, "editor", attempt);
	const { expiresAt } = await status(first.request);
	assert.equal((await status(first.request)).status, "open");
	t.mock.method(Date, "now", () => expiresAt);

	const replacement = await raise();
	assert.notEqual(replacement.request, first.request, "an expired ask does not capture another raise");
	assert.equal((await status(first.request)).status, "expired");
	assert.deepEqual(await raiseRole(w, session, workspace, "editor", attempt), {
		request: first.request,
		status: "expired",
	});
	assert.equal((await status(replacement.request)).status, "open");
	assert.equal(w.rows("requests").length, 2);
});

test("freezes Admins at the asked place, includes the owner only as fallback, and revokes response authority on demotion", async (t) => {
	const { w, workspace, owner, person, role, raise, answer, as, noGrant } = await setup(t);
	const fallback = await raise(workspace, "viewer");
	assert.deepEqual(
		w.rows("request-addressees").map(({ person }) => person),
		[owner.person],
	);
	const ada = await person("Original Admin");
	const later = await person("Later Admin", "editor");
	const { request } = await raise();
	assert.deepEqual(
		w
			.rows("request-addressees")
			.filter((row) => row.request === request)
			.map(({ person }) => person),
		[ada.person],
	);
	await role(later, "admin");
	await assert.rejects(
		as(later, (ctx) => ctx.get(Request, { request })),
		denied,
	);
	await assert.rejects(
		as(owner, (ctx) => ctx.get(Request, { request })),
		denied,
	);
	await role(ada, "editor");
	await as(ada, async (ctx) => {
		const held = await ctx.get(Request, { request });
		assert.equal(held.answer, undefined);
		assert.partialDeepStrictEqual(await held.read?.({}, ctx), { canAnswer: false, outcome: null });
	});
	await noGrant();
	assert.partialDeepStrictEqual(await answer(owner, fallback.request, workspace, "viewer"), { kind: "resolved" });
});

test("approval commits the person's manual grant, Privacy and the first settlement together", async (t) => {
	const { w, store, session, agents, worker, parent, person, as, raise, answer, grants, status } = await setup(t);
	const ada = await person("Admin of both places", "admin", parent);
	const { request } = await raise();
	await assert.rejects(
		as(worker, (ctx) => ctx.get(Request, { request })),
		denied,
	);
	const selected = { workspace: parent, role: "viewer" } as const;
	assert.partialDeepStrictEqual(await answer(ada, request, selected.workspace, selected.role), {
		request,
		kind: "resolved",
		result: selected,
	});
	assert.partialDeepStrictEqual(await grants(), [
		{
			at: parent,
			party: agents,
			role: "viewer",
			source: { kind: "manual" },
			by: { kind: "person", person: ada.person },
		},
	]);
	assert.equal((await store.workspace(session, context))?.private, true, "role approval commits Privacy");
	const receipt = await status(request);
	assert.deepEqual(receipt, {
		request,
		status: "resolved",
		type: AskRole.name,
		raisedAt: receipt.raisedAt,
		expiresAt: receipt.expiresAt,
		closedAt: receipt.closedAt,
	});
	assert.partialDeepStrictEqual(w.rows("request-conversations"), [
		{ request, ...ask.origin, card: "pending", delivery: "pending" },
	]);
});

test("a frozen Admin without Share at the granted place sees only settlement status", async (t) => {
	const { parent, person, as, raise, answer } = await setup(t);
	const ada = await person("Admin of the asked workspace only");
	const bob = await person("Admin of both", "admin", parent);
	const { request } = await raise();
	const outcome = await answer(bob, request, parent);
	assert.equal(outcome?.kind, "resolved");
	await as(ada, async (ctx) => {
		const held = withTicks(await ctx.get(Request, { request }), "view");
		assert.ok(held);
		const inbox = await ctx.get(RequestInbox, {});
		const see = await held.read({}, ctx);
		const { rows } = await inbox.page({ closed: true, limit: 1 }, ctx);
		assert.deepEqual(rows, [see]);
		assert.deepEqual(see.outcome, { request, kind: "resolved", at: outcome.at }, "hide the grant without Share");
		assert.equal(see.answers, undefined);
		assert.equal(see.yourAnswer, undefined);
	});
	await as(bob, async (ctx) => {
		const held = withTicks(await ctx.get(Request, { request }), "view");
		assert.ok(held);
		assert.deepEqual((await held.read({}, ctx)).outcome, outcome);
	});
});

test("an answer needs live Share at the chosen strict ancestor, and a refusal changes nothing", async (t) => {
	const { w, parent, person, role, workspace, session, place, raise, answer, noGrant, respond, status } =
		await setup(t);
	const ada = await person("Admin of the asked workspace only");
	const bob = await person("Admin of both", "admin", parent);
	const outside = await place("Off-path");
	await role(bob, "admin", outside);
	const { request } = await raise();
	await assert.rejects(answer(ada, request, parent), denied, "answer without Share at the chosen ancestor is refused");
	await assert.rejects(answer(bob, request, session), invalid, "answer may not grant in the session itself");
	await assert.rejects(answer(bob, request, outside), invalid, "Share elsewhere doesn't make it a grant target");
	await assert.rejects(
		respond(bob, request, (held, ctx) => held.answer({ answer: { workspace, role: "none" } }, ctx)),
		invalid,
	);
	await noGrant();
	assert.equal((await status(request)).status, "open");
	assert.ok(w.rows("request-addressees").every(({ respondedAt }) => respondedAt === null));
});

test("an answer won't grant after the session moves off the asked path", async (t) => {
	const { store, session, workspace, parent, place, owner, raise, answer, noGrant, status } = await setup(t);
	const other = await place("Other project", parent);
	const { request } = await raise();
	await store.moveWorkspace({ parent: workspace, workspace: session, to: other }, context);
	await assert.rejects(
		answer(owner, request, parent),
		invalid,
		"the original target must still be above the asking session",
	);
	await noGrant();
	assert.equal((await status(request)).status, "open");
});

test("approval sets the requested direct role even if a stronger grant landed while the request was open", async (t) => {
	const { store, session, workspace, agents, owner, raise, answer, grants, status } = await setup(t);
	await store.setRole({ workspace, party: agents, role: "editor", source: BY, by: BY }, context);
	const { request } = await raise(workspace, "viewer");
	await store.setRole({ workspace, party: agents, role: "admin", source: BY, by: BY }, context);
	assert.partialDeepStrictEqual(await answer(owner, request, workspace, "viewer"), {
		kind: "resolved",
		result: { workspace, role: "viewer" },
	});
	assert.partialDeepStrictEqual(await grants(), [
		{ at: workspace, role: "viewer", source: { kind: "manual" }, by: { kind: "person", person: owner.person } },
	]);
	assert.equal((await status(request)).status, "resolved");
	assert.equal(
		(await store.workspace(session, context))?.private,
		true,
		"changing a role does not reopen the session",
	);
});

test("approving the same direct role settles without rewriting the existing grant", async (t) => {
	const { store, session, workspace, agents, owner, raise, answer, grants, status } = await setup(t);
	await store.setRole({ workspace, party: agents, role: "editor", source: BY, by: BY }, context);
	const before = await grants();
	const wasPrivate = (await store.workspace(session, context))?.private;
	const { request } = await raise(workspace, "editor");
	assert.equal((await answer(owner, request))?.kind, "resolved");
	assert.equal((await status(request)).status, "resolved");
	assert.deepEqual(await grants(), before, "identical approval keeps the old grant and its author");
	assert.equal((await store.workspace(session, context))?.private, wasPrivate);
});

test("approving an inherited role sets a direct row at the chosen ancestor", async (t) => {
	const { store, parent, workspace, agents, owner, raise, answer, grants } = await setup(t);
	await store.setRole({ workspace: parent, party: agents, role: "editor", source: BY, by: BY }, context);
	const { request } = await raise(workspace, "editor");
	assert.equal((await answer(owner, request))?.kind, "resolved");
	assert.partialDeepStrictEqual(
		(await grants()).find(({ at }) => at === workspace),
		{
			at: workspace,
			role: "editor",
			source: { kind: "manual" },
		},
	);
});

test("racing answers can commit only one grant at one of their chosen ancestors", async (t) => {
	const { w, parent, workspace, person, raise, answer, grants } = await setup(t);
	const ada = await person("Outer Admin", "admin", parent);
	const bob = await person("Inner Admin");
	const { request } = await raise();
	const results = await Promise.allSettled([answer(ada, request, parent), answer(bob, request, workspace)]);
	assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1, "only one answer commits");
	assert.equal((await grants()).length, 1, "the losing target has no agent role");
	assert.equal(w.rows("request-addressees").filter(({ respondedAt }) => respondedAt !== null).length, 1);
});

test("decline closes the ask without a grant or a Private transition", async (t) => {
	const { w, owner, raise, respond, noGrant, status } = await setup(t);
	const { request } = await raise();
	await respond(owner, request, (held, ctx) => held.decline({ why: "Decline privately" }, ctx));
	const receipt = await status(request);
	assert.deepEqual(receipt, {
		request,
		status: "declined",
		type: AskRole.name,
		raisedAt: receipt.raisedAt,
		expiresAt: receipt.expiresAt,
		closedAt: receipt.closedAt,
	});
	await noGrant();
	assert.partialDeepStrictEqual(w.rows("request-conversations"), [
		{ request, ...ask.origin, card: "pending", delivery: "pending" },
	]);
});

test("expiry at the committing turn rolls back the staged grant, Privacy and response", async (t) => {
	const { w, workspace, session, owner, raise, answer, noGrant, status } = await setup(t);
	const { request } = await raise();
	const { expiresAt } = await status(request);
	const put = RoleWrites.prototype.put;
	t.mock.method(RoleWrites.prototype, "put", async function (this: RoleWrites, ...args: Parameters<typeof put>) {
		const result = await put.apply(this, args);
		const [, row] = args;
		if (row.party.kind === "agent" && row.party.session === session && row.at === workspace)
			t.mock.method(Date, "now", () => expiresAt);
		return result;
	});
	await assert.rejects(
		answer(owner, request),
		(error) => refusalKey(error) === "requestExpired",
		"an answer expiring at commit is refused",
	);
	await noGrant();
	assert.equal(w.rows("request-addressees")[0]?.respondedAt, null);
	await raise(workspace, "admin"); // Wake the deadline loop at the advanced clock.
	await eventually(
		() => status(request),
		({ status }) => status === "expired",
	);
	await noGrant();
});
