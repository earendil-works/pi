// An agents' elevation ask (`pi.things.elevation`, `request-elevation.ts`, target §11 "Elevations") through the
// worker's raise and the real Request answer path: who may raise it and where, its reason, the asks one pending ask at
// a place joins, an exact retry's receipt, its addressees (an elevation making one) and their response authority; an
// approval writing the elevation (the approver's, its end, the request), Privacy and the settlement in one commit,
// checked at that commit (Share at the chosen place, the place between the asked one and the session, an end ahead, the
// ask not expired); a decline; a renewal of the session's last approved ask, wherever and however long ago (a declined
// or expired one counting for nothing); the Role ask it replaced, refused, and an older store's open ones expired as it
// opens; the agents told when an elevation ends, by its time (the store closed or its place archived), another's Take
// back or its place's removal, never of their own drop, each end once, in the conversation chosen at its first try,
// also after a restart; the request access asked again as an elevation comes or goes, not as its end alone changes.
// Separate worlds keep permission changes and clocks apart.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { type TestContext, test } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type EpochMs,
	epochNow,
	epochPlus,
	isChordError,
	NO_TIME,
	type PiRoamPrincipal,
	type Reference,
	Request,
	type RequestId,
	RequestInbox,
	type Rung,
	type SessionId,
	type SessionRequestDelivery,
	SessionRequests,
	SessionRequestWrites,
	sessionOf,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { People, raiseAsServer, SessionDeliveries, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { ElevationWrites } from "../../src/things/elevations.ts";
import { refusalKey } from "../../src/things/messages.ts";
import { AskRole } from "../../src/things/request-builtins.ts";
import { AskElevation } from "../../src/things/request-elevation.ts";
import { eventually } from "../until.ts";
import { TestArea, TestSession } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY = { kind: "plugin", plugin: ids.plugin("test.request-elevation") } as const;
const ask = {
	type: AskElevation.name,
	why: "Set up the release workspace",
	origin: { conversation: "2", toolCall: "call_elevation" },
};
const HOUR = 3_600_000;
const denied = (error: unknown) => isChordError(error, "forbidden");
const invalid = (error: unknown) => isChordError(error, "invalid");
type Person = Extract<PiRoamPrincipal, { kind: "person" }>;
type Attempt = { readonly invocation: string; readonly origin: typeof ask.origin };

function raiseElevation(w: World, session: SessionId, workspace: WorkspaceId, attempt: Attempt) {
	return w.host.root(
		async (ctx) => {
			const writes = await ctx.get(SessionRequestWrites, { session });
			return writes.raise({ ...ask, workspace, input: {}, ...attempt }, ctx);
		},
		context,
		{ principal: { kind: "worker", session } },
	);
}

/** A test bridge's choices: the session's main now, and whether a placement fails before it is recorded. */
type Bridge = { main(): string; fails(delivery: SessionRequestDelivery): boolean };

/** Main conversation 1, every placement recorded. */
const PLAIN: Bridge = { main: () => "1", fails: () => false };

async function setup(t: TestContext, delivered?: SessionRequestDelivery[], choices: Bridge = PLAIN) {
	const bridge = defineFacet((_host, self) =>
		self.contribute(SessionDeliveries, {
			deliver: async (_session, delivery) => {
				if (choices.fails(delivery)) throw new Error("the worker went away");
				delivered?.push(delivery);
				return { kind: "delivered", entry: "1" };
			},
			main: async () => ({ kind: "main", conversation: choices.main() }),
		}),
	);
	const w = await world(context, delivered === undefined ? [] : [{ name: "test.deliveries", facet: bridge }]);
	t.after(() => w.close(context));
	const store = await thingsStore(w.host, context);
	const place = (name: string, parent = store.pi) =>
		store.makeWorkspace({ workspace: parent, kind: TestArea.name, name, input: {}, by: BY }, context);
	const parent = await place("Projects");
	const workspace = await place("Release", parent);
	const makeSession = async (name: string) =>
		sessionOf(
			await store.makeWorkspace(
				{ workspace, kind: TestSession.name, name, input: { shared: true }, by: BY },
				context,
			),
		);
	const session = await makeSession("Ask for access");
	const worker = { kind: "worker", session } as const;
	const agents = { kind: "agent", session } as const;
	const role = (who: Person, role: Rung, at = workspace) =>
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
	const as = <T>(principal: PiRoamPrincipal, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		w.host.root(fn, context, { principal });
	let attempts = 0;
	const raise = (
		at = workspace,
		asking: SessionId = session,
		attempt: Attempt = { invocation: String(++attempts), origin: ask.origin },
	) => raiseElevation(w, asking, at, attempt);
	const respond = <R>(
		who: Person,
		request: RequestId,
		fn: (held: Awaited<ReturnType<typeof responder>>, ctx: Ctx<PiRoamPrincipal>) => Promise<R>,
	) => as(who, async (ctx) => fn(await responder(request, ctx), ctx));
	const answer = (who: Person, request: RequestId, at = workspace, until: EpochMs = epochPlus(epochNow(), HOUR)) =>
		respond(who, request, (held, ctx) => held.answer({ answer: { workspace: at, until } }, ctx));
	const elevations = async () =>
		(await store.elevationsOf(agents, context)).map(({ at, by, until, request }) => ({ at, by, until, request }));
	const noGrant = async () => {
		assert.deepEqual(await elevations(), [], "no elevation was written");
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
		elevations,
		noGrant,
		status,
	};
}

async function responder(request: RequestId, ctx: Ctx<PiRoamPrincipal>) {
	const held = withTicks(await ctx.get(Request, { request }), "respond");
	assert.ok(held);
	return held;
}

test("only the worker raises an elevation ask, and its authenticated session is the one elevated", async (t) => {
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
			AskElevation,
			{ workspace, input: {}, why: ask.why, by: { kind: "agent", session } },
			context,
		),
		denied,
		"trusted generic raise cannot bypass the worker path",
	);
	const different = await makeSession("Other session");
	const { request } = await raise(workspace, different);
	await answer(owner, request);
	assert.deepEqual(await store.elevationsOf({ kind: "agent", session }, context), []);
	assert.deepEqual(
		(await store.elevationsOf({ kind: "agent", session: different }, context)).map(({ at }) => at),
		[workspace],
	);
});

test("an elevation ask names the asking session or a live workspace above it", async (t) => {
	const { w, store, session, agents, place, raise } = await setup(t);
	const unrelated = await place("Elsewhere");
	await store.setRole({ workspace: unrelated, party: agents, role: "participant", source: BY, by: BY }, context);
	await assert.rejects(raise(unrelated), invalid, "off-path elevation ask is refused");
	await assert.rejects(raise(store.pi, ids.session("missing")), denied);
	assert.deepEqual(w.rows("requests"), []);
	assert.equal((await raise(session)).status, "open", "its own session");
	assert.equal((await raise(store.pi)).status, "open", "Global, above it");
});

test("an elevation ask takes no explicit recipients", async (t) => {
	const { w, as, worker, workspace, session, person } = await setup(t);
	const ada = await person("An eligible Admin");
	await as(worker, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session });
		await assert.rejects(
			() => writes.raise({ ...ask, workspace, input: {}, invocation: "1", to: [ada.person] }, ctx),
			invalid,
			"an elevation ask cannot override its Admin recipients",
		);
	});
	assert.deepEqual(w.rows("requests"), []);
});

test("an elevation ask needs a reason of 1 to 500 characters", async (t) => {
	const { w, as, worker, workspace, session } = await setup(t);
	await as(worker, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session });
		const elevation = { ...ask, workspace, input: {}, invocation: "1" };
		for (const why of ["", "x".repeat(501)])
			await assert.rejects(() => writes.raise({ ...elevation, why }, ctx), invalid, "a reason out of bounds");
		assert.deepEqual(w.rows("requests"), []);
		assert.equal((await writes.raise({ ...elevation, why: "x".repeat(500) }, ctx)).status, "open");
	});
});

test("pending elevation asks join by session and workspace, not by attempt; a closed one captures no new ask", async (t) => {
	const { w, workspace, parent, owner, makeSession, raise, respond } = await setup(t);
	const [one, two] = await Promise.all([raise(), raise()]);
	assert.deepEqual(two, one, "concurrent asks at one place share one request");
	assert.equal(w.rows("requests").length, 1);
	assert.notEqual((await raise(parent)).request, one.request);
	assert.notEqual((await raise(workspace, await makeSession("Separate party"))).request, one.request);
	await respond(owner, one.request, (held, ctx) => held.decline({}, ctx));
	assert.notEqual((await raise()).request, one.request, "a decline does not pin the key forever");
});

test("an elevation ask replaces an expired pending one without waiting for the deadline loop", async (t) => {
	const { w, raise, status } = await setup(t);
	const first = await raise();
	const { expiresAt } = await status(first.request);
	t.mock.method(Date, "now", () => expiresAt);
	const replacement = await raise();
	assert.notEqual(replacement.request, first.request, "an expired ask does not capture another raise");
	assert.equal((await status(first.request)).status, "expired");
	assert.equal((await status(replacement.request)).status, "open");
	assert.equal(w.rows("requests").length, 2);
});

test("freezes Admins at the asked place, the owner only as fallback, and revokes response authority on demotion", async (t) => {
	const { w, workspace, owner, person, role, raise, answer, as, noGrant, parent } = await setup(t);
	const fallback = await raise(parent);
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
	await role(ada, "editor");
	await as(ada, async (ctx) => {
		const held = await ctx.get(Request, { request });
		assert.equal(held.answer, undefined);
		assert.partialDeepStrictEqual(await held.read?.({}, ctx), { canAnswer: false, outcome: null });
	});
	await noGrant();
	assert.partialDeepStrictEqual(await answer(owner, fallback.request, parent), { kind: "resolved" });
	void workspace;
});

// Astra, ERNDL-1551 step 2: the addressees and the response authority read role rows only.
test("addresses a person Admin by an elevation alone at the asked place; its Take back revokes their response", async (t) => {
	const { w, store, workspace, raise, as } = await setup(t);
	// No role row anywhere: an addressee by the elevation alone.
	const eve = {
		kind: "person",
		name: "Elevated Eve",
		person: await store.createPerson({ name: "Elevated Eve", madeBy: BY }, context),
	} as const;
	const party = { kind: "person", person: eve.person } as const;
	await store.elevate({ workspace, party, until: NO_TIME, by: BY }, context);
	const { request } = await raise();
	assert.ok(
		w.rows("request-addressees").some((row) => row.request === request && row.person === eve.person),
		"an addressee by the elevation alone",
	);
	await as(eve, async (ctx) => {
		const held = withTicks(await ctx.get(Request, { request }), "view", "respond");
		assert.ok(held, "answering by the elevation");
		await store.takeBack({ workspace, party }, context);
		await until(
			held.state,
			(state) => state.kind === "live" && !held.granted.has("respond"),
			within("the answer revoked with the elevation", ctx),
		);
	});
});

test("approval writes the elevation (the approver's, its end, the request), Privacy and the settlement together", async (t) => {
	const { w, store, session, worker, parent, person, as, raise, answer, elevations, status } = await setup(t);
	const ada = await person("Admin of both places", "admin", parent);
	const { request } = await raise(parent);
	await assert.rejects(
		as(worker, (ctx) => ctx.get(Request, { request })),
		denied,
	);
	const until = epochPlus(epochNow(), HOUR);
	assert.partialDeepStrictEqual(await answer(ada, request, parent, until), {
		request,
		kind: "resolved",
		result: { workspace: parent, until },
	});
	assert.deepEqual(await elevations(), [{ at: parent, by: { kind: "person", person: ada.person }, until, request }]);
	assert.equal((await store.workspace(session, context))?.private, true, "approval commits Privacy");
	assert.equal((await status(request)).status, "resolved");
	assert.partialDeepStrictEqual(w.rows("request-conversations"), [
		{ request, ...ask.origin, card: "pending", delivery: "pending" },
	]);
});

test("an addressee no longer holding Share where it was granted sees only settlement status", async (t) => {
	const { person, role, as, raise, answer } = await setup(t);
	const ada = await person("Ada");
	const bob = await person("Bob");
	const { request } = await raise();
	const outcome = await answer(bob, request);
	assert.equal(outcome?.kind, "resolved");
	await role(ada, "editor");
	await as(ada, async (ctx) => {
		const held = withTicks(await ctx.get(Request, { request }), "view");
		assert.ok(held, "a frozen addressee still reads it");
		const see = await held.read({}, ctx);
		assert.deepEqual(see.outcome, { request, kind: "resolved", at: outcome.at }, "hide the grant without Share");
		assert.equal(see.answers, undefined);
		const { rows } = await (await ctx.get(RequestInbox, {})).page({ closed: true, limit: 1 }, ctx);
		assert.deepEqual(rows, [see]);
	});
	await as(bob, async (ctx) => {
		const held = withTicks(await ctx.get(Request, { request }), "view");
		assert.ok(held);
		assert.deepEqual((await held.read({}, ctx)).outcome, outcome);
	});
});

test("an answer needs Share at its place, the asked one or one below it on the session's path, and an end ahead", async (t) => {
	const { w, parent, person, role, workspace, session, place, raise, answer, noGrant, status } = await setup(t);
	const ada = await person("Admin of the asked workspace only");
	const bob = await person("Admin of both", "admin", parent);
	const outside = await place("Off-path");
	await role(bob, "admin", outside);
	const { request } = await raise(parent);
	await assert.rejects(answer(ada, request, parent), denied, "answer without Share at the chosen place is refused");
	await assert.rejects(answer(bob, request, outside), invalid, "Share elsewhere doesn't make it a grant target");
	const narrower = await raise(workspace);
	await assert.rejects(answer(bob, narrower.request, parent), invalid, "never wider than the asked place");
	await assert.rejects(
		answer(bob, request, workspace, epochPlus(epochNow(), -1)),
		(error) => refusalKey(error) === "elevationEnded",
		"an end already past is refused",
	);
	await noGrant();
	assert.equal((await status(request)).status, "open");
	assert.ok(w.rows("request-addressees").every(({ respondedAt }) => respondedAt === null));
	assert.equal((await answer(bob, request, session, NO_TIME))?.kind, "resolved", "narrower: the session itself");
});

test("an answer won't grant after the session moves off the asked path", async (t) => {
	const { store, session, workspace, parent, place, owner, raise, answer, noGrant, status } = await setup(t);
	const other = await place("Other project", parent);
	const { request } = await raise();
	await store.moveWorkspace({ parent: workspace, workspace: session, to: other }, context);
	await assert.rejects(answer(owner, request), invalid, "the asked place must still be above the asking session");
	await noGrant();
	assert.equal((await status(request)).status, "open");
});

test("approval leaves the agents' role row at the place as it was, the elevation on top", async (t) => {
	const { store, workspace, agents, owner, raise, answer } = await setup(t);
	await store.setRole({ workspace, party: agents, role: "editor", source: BY, by: BY }, context);
	const { request } = await raise();
	assert.equal((await answer(owner, request))?.kind, "resolved");
	assert.deepEqual(
		(await store.rolesOf(agents, context)).filter(({ at }) => at === workspace).map(({ role }) => role),
		["editor"],
		"the role row underneath stays",
	);
	assert.equal((await store.elevationsAt(workspace, context)).length, 1);
});

test("racing answers commit one elevation", async (t) => {
	const { w, parent, workspace, person, raise, answer, elevations } = await setup(t);
	const ada = await person("Outer Admin", "admin", parent);
	const bob = await person("Inner Admin");
	const { request } = await raise();
	const results = await Promise.allSettled([answer(ada, request, workspace), answer(bob, request, workspace)]);
	assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1, "only one answer commits");
	assert.equal((await elevations()).length, 1);
	assert.equal(w.rows("request-addressees").filter(({ respondedAt }) => respondedAt !== null).length, 1);
});

test("a decline closes the ask without an elevation or a Private transition", async (t) => {
	const { owner, raise, respond, noGrant, status } = await setup(t);
	const { request } = await raise();
	await respond(owner, request, (held, ctx) => held.decline({ why: "Not now" }, ctx));
	assert.equal((await status(request)).status, "declined");
	await noGrant();
});

test("expiry at the committing turn rolls back the staged elevation, Privacy and response", async (t) => {
	const { w, owner, raise, answer, noGrant, status } = await setup(t);
	const { request } = await raise();
	const { expiresAt } = await status(request);
	const put = ElevationWrites.prototype.put;
	t.mock.method(
		ElevationWrites.prototype,
		"put",
		async function (this: ElevationWrites, ...args: Parameters<typeof put>) {
			const result = await put.apply(this, args);
			t.mock.method(Date, "now", () => expiresAt);
			return result;
		},
	);
	await assert.rejects(
		answer(owner, request, undefined, epochPlus(expiresAt, HOUR)),
		(error) => refusalKey(error) === "requestExpired",
		"an answer expiring at commit is refused",
	);
	await noGrant();
	assert.equal(w.rows("request-addressees")[0]?.respondedAt, null);
});

test("a role ask is no longer raised; an older store's open one expires as the store opens", async (t) => {
	const { w, as, worker, session, raise } = await setup(t);
	await as(worker, async (ctx) => {
		const writes = await ctx.get(SessionRequestWrites, { session });
		await assert.rejects(
			() =>
				writes.raise(
					{ ...ask, type: AskRole.name, workspace: session, input: { role: "editor" }, invocation: "1" },
					ctx,
				),
			/ask for an elevation/,
			"a role ask is refused, naming its replacement",
		);
	});
	const { request } = await raise();
	await w.stop(context);
	// As an older store holds it: an open Role ask.
	const db = new DatabaseSync(w.path);
	try {
		db.prepare(`UPDATE "pi.things.store:pi.things.requests" SET "type" = ?, "input" = ? WHERE "request" = ?`).run(
			AskRole.name,
			JSON.stringify({ role: "editor" }),
			request,
		);
	} finally {
		db.close();
	}
	const again = await world(context, [], { at: w.path });
	t.after(() => again.close(context));
	await eventually(
		() =>
			again.host.root(async (ctx) => (await ctx.get(SessionRequests, { session })).read({ request }, ctx), context, {
				principal: { kind: "worker", session },
			}),
		(row) => row.status === "expired",
	);
});

test("tells the agents of an elevation's end by its time and of another's Take back, never of their own drop", async (t) => {
	const delivered: SessionRequestDelivery[] = [];
	const { w, workspace, session, agents, person } = await setup(t, delivered);
	const ada = await person("Ada");
	const store = await w.host.get(ThingsStore, {}, context);
	const elevate = (until: EpochMs) => store.elevate({ workspace, party: agents, until, by: BY }, context);
	const told = () => delivered.flatMap((delivery) => (delivery.kind === "elevation" ? [delivery.text] : []));
	await elevate(epochPlus(epochNow(), 200));
	await eventually(told, (texts) => texts.length === 1);
	// Their own drop first: a note of it would come before Ada's.
	await elevate(NO_TIME);
	await store.takeBack({ workspace, party: agents, caller: { kind: "agent", session } }, context);
	await elevate(NO_TIME);
	await store.takeBack({ workspace, party: agents, caller: { kind: "person", person: ada.person } }, context);
	await eventually(told, (texts) => texts.length >= 2);
	const texts = told();
	assert.match(texts[0]!, /^Your Admin at Release \(.+\) ended: its time ran out\./, "told of its end");
	assert.match(texts[1]!, /ended: taken back by Ada\./, "nothing of their own drop: the next note Ada's");
});

test("a retry of an invocation answers the request it raised, approved since, never a new ask", async (t) => {
	const { owner, raise, answer } = await setup(t);
	const attempt = { invocation: "77", origin: ask.origin };
	const first = await raise(undefined, undefined, attempt);
	await answer(owner, first.request);
	assert.deepEqual(
		await raise(undefined, undefined, attempt),
		{ request: first.request, status: "resolved" },
		"the retry reads the approved ask",
	);
});

test("tells the agents of an end their store recorded but went down before telling", async (t) => {
	const delivered: SessionRequestDelivery[] = [];
	const { w, workspace, session } = await setup(t, delivered);
	await w.stop(context);
	// As a store that recorded the end in its open's commit and went down before it went live.
	const db = new DatabaseSync(w.path);
	try {
		db.prepare(
			`INSERT INTO "pi.things.store:pi.things.elevation-ends" ("id", "session", "at", "place", "end", "end$v", "$v") ` +
				"VALUES (?, ?, ?, ?, ?, 1, 1)",
		).run("0190a0a0-0000-7000-8000-000000000001", session, workspace, "Release", JSON.stringify({ kind: "expired" }));
	} finally {
		db.close();
	}
	const bridge = defineFacet((_host, self) =>
		self.contribute(SessionDeliveries, {
			deliver: async (_session, delivery) => {
				delivered.push(delivery);
				return { kind: "delivered", entry: "1" };
			},
			main: async () => ({ kind: "main", conversation: "1" }),
		}),
	);
	const again = await world(context, [{ name: "test.deliveries", facet: bridge }], { at: w.path });
	t.after(() => again.close(context));
	await eventually(
		() => delivered.filter(({ kind }) => kind === "elevation").length,
		(count) => count === 1,
	);
	assert.deepEqual(again.rows("elevation-ends"), [], "forgotten once told");
});

test("tells the agents of an end that came while the store was closed, once it is open", async (t) => {
	const delivered: SessionRequestDelivery[] = [];
	const { w, store, workspace, agents } = await setup(t, delivered);
	const until = epochPlus(epochNow(), HOUR);
	await store.elevate({ workspace, party: agents, until, by: BY }, context);
	await w.stop(context);
	t.mock.method(Date, "now", () => until + 1);
	const bridge = defineFacet((_host, self) =>
		self.contribute(SessionDeliveries, {
			deliver: async (_session, delivery) => {
				delivered.push(delivery);
				return { kind: "delivered", entry: "1" };
			},
			main: async () => ({ kind: "main", conversation: "1" }),
		}),
	);
	const again = await world(context, [{ name: "test.deliveries", facet: bridge }], { at: w.path });
	t.after(() => again.close(context));
	await eventually(
		() => delivered.flatMap((d) => (d.kind === "elevation" ? [d.text] : [])),
		(texts) => texts.length === 1 && /its time ran out/.test(texts[0]!),
	);
});

test("places an end in the conversation chosen at its first try, a retry after main changed too", async (t) => {
	const delivered: SessionRequestDelivery[] = [];
	let main = "1";
	let failures = 1;
	let asked = 0;
	const { store, workspace, agents } = await setup(t, delivered, {
		main: () => {
			asked++;
			return main;
		},
		fails: (delivery) => {
			if (delivery.kind !== "elevation" || failures === 0) return false;
			failures--;
			// The session's main changes before the retry.
			main = "7";
			return true;
		},
	});
	await store.elevate({ workspace, party: agents, until: NO_TIME, by: BY }, context);
	await store.takeBack({ workspace, party: agents }, context);
	await eventually(
		() => delivered.flatMap((d) => (d.kind === "elevation" ? [d.conversation] : [])),
		(conversations) => conversations.length > 0,
	);
	assert.deepEqual(
		delivered.flatMap((d) => (d.kind === "elevation" ? [d.conversation] : [])),
		["1"],
		"placed once, in the first chosen conversation",
	);
	assert.equal(asked, 1, "the session's main asked once: the retry reads the one kept");
});

test("tells the agents of an end while the grant's place is archived, and of their place's removal", async (t) => {
	const delivered: SessionRequestDelivery[] = [];
	const { w, store, place, agents } = await setup(t, delivered);
	const told = () => delivered.flatMap((d) => (d.kind === "elevation" ? [d.text] : []));
	const other = await place("Other");
	await store.elevate({ workspace: other, party: agents, until: epochPlus(epochNow(), 300), by: BY }, context);
	await store.setArchived({ parent: store.pi, workspace: other, archived: true }, context);
	await eventually(told, (texts) => texts.length === 1);
	assert.match(told()[0]!, /^Your Admin at Other \(.+\) ended: its time ran out\./, "told while archived");
	const gone = await place("Gone");
	const below = await place("Below", gone);
	await store.elevate({ workspace: gone, party: agents, until: NO_TIME, by: BY }, context);
	await store.elevate({ workspace: below, party: agents, until: NO_TIME, by: BY }, context);
	await store.removeWorkspace({ workspace: gone }, context);
	// The removal swept and every end it recorded placed.
	await eventually(
		() => w.runs("pi.things.remove") + w.rows("elevation-ends").length,
		(left) => left === 0,
	);
	const removals = told().slice(1);
	assert.ok(
		removals.some((text) => /^Your Admin at Gone \(.+\) ended: the place was removed\./.test(text)),
		"told of the removal, by name",
	);
	assert.ok(
		removals.some((text) => /^Your Admin at Below \(.+\) ended: the place was removed\./.test(text)),
		"told of a removal below, by name",
	);
});

test("tells two ends in one millisecond apart", async (t) => {
	const delivered: SessionRequestDelivery[] = [];
	const { store, workspace, agents } = await setup(t, delivered);
	const now = epochNow();
	t.mock.method(Date, "now", () => now);
	for (let round = 0; round < 2; round++) {
		await store.elevate({ workspace, party: agents, until: NO_TIME, by: BY }, context);
		await store.takeBack({ workspace, party: agents }, context);
	}
	await eventually(
		() => delivered.filter(({ kind }) => kind === "elevation").length,
		(count) => count === 2,
	);
	const notices = delivered.flatMap((d) => (d.kind === "elevation" ? [d.id] : []));
	assert.equal(new Set(notices).size, 2, "two notices, each its own id");
});

// Astra, ERNDL-1551 step 2 round 2: a renewal changing only an elevation's end asked every request's access again.
test("asks the request access again as an elevation is granted or goes, never as only its end changes", async (t) => {
	const { w, store, workspace, agents } = await setup(t);
	const direct = await w.host.get(ThingsStore, {}, context);
	const revision = () => direct.requestAccessRevision.value;
	await store.elevate({ workspace, party: agents, until: epochPlus(epochNow(), HOUR), by: BY }, context);
	const granted = revision();
	await store.elevate({ workspace, party: agents, until: epochPlus(epochNow(), 2 * HOUR), by: BY }, context);
	assert.equal(revision(), granted, "the same after a new end alone");
	await store.takeBack({ workspace, party: agents }, context);
	await eventually(revision, (now) => now !== granted);
});

test("a first ask renews nothing; one after an approval renews it, wherever and however long ago", async (t) => {
	const { owner, raise, answer, parent, workspace, as } = await setup(t);
	const input = (request: RequestId) =>
		as(owner, async (ctx) => (await withTicks(await ctx.get(Request, { request }), "view")!.read({}, ctx)).input);
	const first = await raise();
	assert.deepEqual(await input(first.request), {}, "a first ask renews nothing");
	await answer(owner, first.request, undefined, NO_TIME);
	const later = epochPlus(epochNow(), 30 * 24 * HOUR);
	t.mock.method(Date, "now", () => later);
	assert.deepEqual(
		await input((await raise(parent)).request),
		{ renewal: { lasted: 0, workspace } },
		"a month on, at another place: the last approval's place, until taken back",
	);
});

test("a declined or expired ask renews nothing, nor hides the approval before it", async (t) => {
	const { owner, raise, answer, respond, as } = await setup(t);
	const input = (request: RequestId) =>
		as(owner, async (ctx) => (await withTicks(await ctx.get(Request, { request }), "view")!.read({}, ctx)).input);
	const declined = await raise();
	await respond(owner, declined.request, (held, ctx) => held.decline({ why: "Not now" }, ctx));
	const expiring = await raise();
	assert.deepEqual(await input(expiring.request), {}, "after a declined one alone");
	const expired = epochPlus(epochNow(), 8 * 24 * HOUR);
	t.mock.method(Date, "now", () => expired);
	const next = await raise();
	assert.notEqual(next.request, expiring.request, "the expired one replaced");
	assert.deepEqual(await input(next.request), {}, "after an expired one alone");
	await answer(owner, next.request, undefined, epochPlus(expired, HOUR));
	const again = await raise();
	await respond(owner, again.request, (held, ctx) => held.decline({ why: "Not now" }, ctx));
	const renewal = (await input((await raise()).request)) as { renewal?: { lasted: number } };
	const lasted = renewal.renewal?.lasted ?? -1;
	assert.ok(lasted > HOUR - 60_000 && lasted <= HOUR, `the approval before the declined one, its span: ${lasted}`);
});

test("forgets what a session renews with the session", async (t) => {
	const { w, store, owner, raise, answer, session } = await setup(t);
	await answer(owner, (await raise()).request, undefined, NO_TIME);
	assert.equal(w.rows("elevation-approvals").length, 1, "the approval kept");
	await store.removeWorkspace({ workspace: session }, context);
	await eventually(
		() => w.rows("elevation-approvals").length,
		(count) => count === 0,
	);
});

// Astra, ERNDL-1551 step 3 round 2: an archived session's approval outlived its removal.
test("forgets what an archived session renews when a place above it is removed", async (t) => {
	const { w, store, owner, raise, answer, session, workspace } = await setup(t);
	await answer(owner, (await raise()).request, undefined, NO_TIME);
	await store.setArchived({ parent: workspace, workspace: session, archived: true }, context);
	await store.removeWorkspace({ workspace }, context);
	await eventually(
		() => w.rows("elevation-approvals").length,
		(count) => count === 0,
	);
});

// Astra, ERNDL-1551 step 3 round 2: the renewal showed the last grant's place to an answerer its settlement hides it from.
test("shows a renewal's place only to an answerer holding Share there", async (t) => {
	const { raise, answer, parent, person, as } = await setup(t);
	const input = (who: Person, request: RequestId) =>
		as(who, async (ctx) => (await withTicks(await ctx.get(Request, { request }), "view")!.read({}, ctx)).input);
	const bea = await person("Bea", "admin", parent);
	await answer(bea, (await raise(parent)).request, parent, NO_TIME);
	const ada = await person("Ada");
	const { request } = await raise();
	assert.deepEqual(await input(bea, request), { renewal: { lasted: 0, workspace: parent } }, "Share there: the place");
	assert.deepEqual(await input(ada, request), { renewal: { lasted: 0 } }, "no Share there: how long alone");
});

/**
 * Removes `workspace` in `w`, copying its store to a snapshot as the sweep's clear of `cleared` begins (its first read
 * of the elevations there; the cut's own read of its root comes first and is let through), then stops `w`: what a
 * crash during the sweep leaves.
 */
async function removedUntilCrash(
	t: TestContext,
	w: World,
	store: Awaited<ReturnType<typeof thingsStore>>,
	workspace: WorkspaceId,
	cleared: WorkspaceId,
	cutReads: number,
): Promise<string> {
	const snapshot = `${w.path}.snapshot`;
	const original = ElevationWrites.prototype.at;
	let reads = 0;
	let taken = false;
	t.mock.method(
		ElevationWrites.prototype,
		"at",
		function (this: ElevationWrites, ...args: Parameters<typeof original>) {
			if (!taken && args[1] === cleared && ++reads > cutReads) {
				taken = true;
				const db = new DatabaseSync(w.path);
				try {
					db.prepare("VACUUM INTO ?").run(snapshot);
				} finally {
					db.close();
				}
			}
			return original.apply(this, args);
		},
	);
	await store.removeWorkspace({ workspace }, context);
	await eventually(
		() => taken,
		(done) => done,
	);
	await w.stop(context);
	return snapshot;
}

/** A world at `path` with a delivery bridge recording the elevations' ends it places. */
async function reopened(t: TestContext, path: string) {
	const ends: SessionRequestDelivery[] = [];
	const bridge = defineFacet((_host, self) =>
		self.contribute(SessionDeliveries, {
			main: async () => ({ kind: "main", conversation: "1" }),
			deliver: async (_session, delivery) => {
				if (delivery.kind === "elevation") ends.push(delivery);
				return { kind: "delivered", entry: "1" };
			},
		}),
	);
	const again = await world(context, [{ name: "test.deliveries", facet: bridge }], { at: path });
	t.after(() => again.close(context));
	await thingsStore(again.host, context);
	return { again, ends };
}

// Astra, ERNDL-1551 step 3 round 3: a removal job's version bump left an older run blocked on a cold start.
test("finishes a removal cut short by a crash as the store starts again, clearing what is left below", async (t) => {
	const { w, store, workspace, session } = await setup(t);
	await store.setArchived({ parent: workspace, workspace: session, archived: true }, context);
	const snapshot = await removedUntilCrash(t, w, store, workspace, session, 0);
	const { again } = await reopened(t, snapshot);
	await eventually(
		() => again.runs("pi.things.remove"),
		(runs) => runs === 0,
	);
	assert.equal(
		again.rows("workspaces").some((row) => row.workspace === session),
		false,
		"the archived session below cleared on a cold start",
	);
});

// Astra, ERNDL-1551 step 3 round 3: an elevation at a removed place outlived its cut, so a crash before the sweep's
// clear let its end pass as an expiry of "a place".
test("tells the agents of their place's removal by name, an end passed while a crash held up the sweep", async (t) => {
	const { w, store, owner, raise, answer, workspace, parent, session } = await setup(t);
	const due = epochPlus(epochNow(), HOUR);
	await answer(owner, (await raise()).request, workspace, due);
	await store.moveWorkspace({ parent: workspace, workspace: session, to: parent }, context);
	// The cut reads its root's elevations once; the sweep's clear of it again.
	const snapshot = await removedUntilCrash(t, w, store, workspace, workspace, 1);
	t.mock.method(Date, "now", () => due + 1);
	const { again, ends } = await reopened(t, snapshot);
	await eventually(
		() => again.rows("elevation-ends"),
		(rows) => rows.length === 0,
	);
	assert.deepEqual(
		ends.flatMap((end) => (end.kind === "elevation" ? [{ place: end.place, why: end.why }] : [])),
		[{ place: "Release", why: "removed" }],
		"told once, of the removal, by name",
	);
	assert.equal(again.rows("elevations").length, 0, "gone with the cut");
});

// Astra, ERNDL-1551 step 4 delta: a restore's own sweep told an archived session of an end, its session restored in the
// same write before the delivery looked.
test("tells no archived session of an end a restore sweeps, a live one of its archived place's", async (t) => {
	const told: SessionId[] = [];
	// As the sessions plugin's bridge checks it: a session gone or archived takes nothing.
	let things: Reference<typeof Things> | undefined;
	const gone = async (session: SessionId, ctx: Ctx<PiRoamPrincipal>) =>
		(await things!.archivedOf({ workspaces: [session] }, ctx))[0]?.archived !== false;
	const bridge = defineFacet((_host, self) =>
		self.contribute(SessionDeliveries, {
			main: async (session, ctx) =>
				(await gone(session, ctx)) ? { kind: "gone" } : { kind: "main", conversation: "1" },
			deliver: async (session, delivery, ctx) => {
				if (await gone(session, ctx)) return { kind: "gone" };
				if (delivery.kind === "elevation") told.push(session);
				return { kind: "delivered", entry: "1" };
			},
		}),
	);
	const w = await world(context, [{ name: "test.deliveries", facet: bridge }]);
	t.after(() => w.close(context));
	const store = await thingsStore(w.host, context);
	things = await w.host.get(Things, {}, context);
	const at = await store.makeWorkspace(
		{ workspace: store.pi, kind: TestArea.name, name: "Release", input: {}, by: BY },
		context,
	);
	const make = async (name: string) =>
		sessionOf(
			await store.makeWorkspace(
				{ workspace: at, kind: TestSession.name, name, input: { shared: true }, by: BY },
				context,
			),
		);
	const archived = await make("Archived");
	const live = await make("Live");
	const end = epochPlus(epochNow(), HOUR);
	for (const session of [archived, live])
		await store.elevate({ workspace: at, party: { kind: "agent", session }, until: end, by: BY }, context);
	await store.moveWorkspace({ workspace: live, parent: at, to: store.pi }, context);
	await store.setArchived({ workspace: at, parent: store.pi, archived: true }, context);
	t.mock.method(Date, "now", () => end + 1);
	await store.setArchived({ workspace: at, parent: store.pi, archived: false }, context);
	await eventually(
		() => w.rows("elevation-ends").length,
		(left) => left === 0,
	);
	assert.deepEqual(
		told.map((session) => (session === live ? "live" : "archived")),
		["live"],
		"the live session's agents alone told",
	);
});
