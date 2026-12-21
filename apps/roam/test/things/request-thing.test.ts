// A worker's Make request uses normal Make as its authenticated respondent. Each test has its own SQLite world.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	type Ctx,
	checkValue,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	type JsonValue,
	type KindName,
	obj,
	type PiRoamPrincipal,
	participant,
	plugin,
	Request,
	type RequestId,
	type RequestOutcome,
	type Rung,
	SessionRequests,
	SessionRequestWrites,
	type Source,
	sessionOf,
	str,
	ThingId,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ServerHooks, Things, thingInterface, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, refused, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { ThingRequest } from "@earendil-works/pi-roam/v1/worker";
import { ThingRequestForm } from "../../src/things/request-builtins.ts";
import { SessionRequestsV1 } from "../../src/things/request-contract.ts";
import { RequestStore } from "../../src/things/request-store.ts";
import { TreeWrites } from "../../src/things/tree.ts";
import { eventually } from "../until.ts";
import { Board, TestArea, TestSession } from "./kinds.ts";
import { world } from "./world.ts";

const kinds = plugin("test.request-thing");
const BY = { kind: "plugin", plugin: kinds.name } as const;
const Resource = kinds.interface("resource", { version: 1, ticks: {} });
const Input = obj({ secret: str() });
const Basic = kinds.thing("basic", {
	implements: Resource,
	version: 1,
	input: Input,
	make: { atLeast: participant },
	ticks: {},
});
const Advanced = kinds.thing("advanced", {
	implements: Resource,
	version: 1,
	input: Input,
	make: { atLeast: editor },
	ticks: {},
});
type Person = Extract<PiRoamPrincipal, { kind: "person" }>;

async function setup(t: TestContext) {
	const preparing = new Map<string, () => Promise<void>>();
	const prepared = new Map<ThingId, Source>();
	const made = new Map<ThingId, Source>();
	const deleted = new Set<ThingId>();
	const facets = [
		{
			name: "request-thing-kinds",
			facet: defineFacet((host) => {
				thingInterface(host, Resource);
				const hooks: ServerHooks<{ secret: string }> = {
					making: async ({ input, by, thing }) => {
						prepared.set(thing, by);
						await preparing.get(input.secret)?.();
					},
					made: async ({ thing, by }) => {
						made.set(thing, by);
					},
					deleted: async (thing) => {
						prepared.delete(thing);
						deleted.add(thing);
					},
				};
				thingServer(host, Basic, { ...hooks, implement: () => ({}) });
				thingServer(host, Advanced, { ...hooks, implement: () => ({}) });
			}),
		},
	];
	const w = await world(context, facets);
	t.after(() => w.close(context));
	const store = await thingsStore(w.host, context);
	const workspace = await store.makeWorkspace(
		{ workspace: store.pi, kind: TestArea.name, name: "Lab", input: {}, by: BY },
		context,
	);
	const session = sessionOf(
		await store.makeWorkspace(
			{ workspace, kind: TestSession.name, name: "Asking session", input: { shared: true }, by: BY },
			context,
		),
	);
	const worker = { kind: "worker", session } as const;
	await store.setRole(
		{ workspace, party: { kind: "agent", session }, role: "participant", source: BY, by: BY },
		context,
	);
	const role = ({ person }: Person, role: Rung) =>
		store.setRole({ workspace, party: { kind: "person", person }, role, source: BY, by: BY }, context);
	const person = async (name: string, rung: Rung = "participant"): Promise<Person> => {
		const principal: Person = {
			kind: "person",
			name,
			person: await store.createPerson({ name, madeBy: BY }, context),
		};
		await role(principal, rung);
		return principal;
	};
	const as = <R>(principal: PiRoamPrincipal, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<R>) =>
		w.host.root(act, context, { principal });
	let attempts = 0;
	const raise = (
		kind: KindName,
		{ invocation = String(++attempts), prefill }: { invocation?: string; prefill?: JsonValue } = {},
	) =>
		as(worker, async (ctx) => {
			const writes = await ctx.get(SessionRequestWrites, { session });
			return writes.raise(
				{
					type: ThingRequest.name,
					workspace,
					input: { kind, ...(prefill === undefined ? {} : { prefill }) },
					why: "Set up the lab",
					origin: { conversation: "2", toolCall: "call_make" },
					invocation,
				},
				ctx,
			);
		});
	const asRespondent = <R>(
		principal: Person,
		request: RequestId,
		act: (held: Awaited<ReturnType<typeof responder>>, ctx: Ctx<PiRoamPrincipal>) => Promise<R>,
	) => as(principal, async (ctx) => act(await responder(request, ctx), ctx));
	const answer = (
		principal: Person,
		request: RequestId,
		kind: KindName,
		input: JsonValue = { secret: "not a request reply" },
		name = "New resource",
	) => asRespondent(principal, request, (held, ctx) => held.answer({ answer: { kind, name, input } }, ctx));
	const read = (principal: Person, request: RequestId) =>
		as(principal, async (ctx) => {
			const held = withTicks(await ctx.get(Request, { request }), "view");
			assert.ok(held);
			return held.read({}, ctx);
		});
	const things = () => w.rows("things").filter(({ kind }) => kind === Basic.name || kind === Advanced.name);
	const block = (secret: string) => {
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		preparing.set(secret, () => {
			entered.resolve();
			return release.promise;
		});
		return { entered: entered.promise, release: release.resolve };
	};
	return {
		w,
		store,
		workspace,
		session,
		worker,
		role,
		person,
		as,
		raise,
		read,
		answer,
		asRespondent,
		preparing,
		prepared,
		made,
		deleted,
		things,
		block,
		facets,
	};
}

async function responder(request: RequestId, ctx: Ctx<PiRoamPrincipal>) {
	const held = withTicks(await ctx.get(Request, { request }), "respond");
	assert.ok(held);
	return held;
}

const MakeResult = obj({ thing: ThingId });

function thingFrom(outcome: RequestOutcome | null): ThingId {
	assert.ok(outcome?.kind === "resolved");
	assert.equal(checkValue(MakeResult, outcome.result), undefined);
	return (outcome.result as { thing: ThingId }).thing;
}

describe("a worker's Make request", () => {
	it("checks suggestions before storing them and accepts only a name for an interface", async (t) => {
		const { w, person, raise, read } = await setup(t);
		const ada = await person("Ada");
		await assert.rejects(raise(Basic.name, { prefill: { input: { unknown: true } } }), /Invalid prefill/);
		await assert.rejects(raise(Basic.name, { prefill: { input: { secret: 5 } } }), /Invalid prefill/);
		await assert.rejects(raise(Resource.name, { prefill: { input: {} } }), /Invalid prefill/);
		assert.deepEqual(w.rows("requests"), []);
		const prefill = { name: "Lab" };
		const { request } = await raise(Resource.name, { prefill });
		assert.deepEqual((await read(ada, request)).input, { kind: Resource.name, category: "interface", prefill });
	});

	it("reads the original version's Make targets and choices unchanged", () => {
		const target = { kind: Basic.name, category: "kind" };
		const choice = { kind: Basic.name, name: "Lab" };
		assert.deepEqual(ThingRequestForm.inputAt(target, 1), target);
		assert.deepEqual(ThingRequestForm.answerAt(choice, 1), choice);
	});

	it("is not available through the public generic raise", async (t) => {
		const { w, workspace, person, as } = await setup(t);
		const things = await w.host.get(Things, {}, context);
		const args = { type: ThingRequest.name, input: { kind: Basic.name }, why: "test" };
		await refused(things.raise({ ...args, workspace, by: BY }, context), "invalid", "requestTypeUnavailable");
		await as(await person("Ada"), async (ctx) => {
			const ref = withTicks(await ctx.get(Workspace, { workspace }), "request");
			assert.ok(ref);
			await refused(ref.raise(args, ctx), "invalid", "requestTypeUnavailable");
		});
		assert.deepEqual(w.rows("requests"), []);
	});

	it("binds a concrete request to the exact kind and workspace, using the respondent as maker", async (t) => {
		const { store, workspace, person, raise, read, answer, things, made, prepared } = await setup(t);
		const ada = await person("Ada", "editor");
		const { request } = await raise(Basic.name);
		await assert.rejects(
			answer(ada, request, Advanced.name),
			/does not match the requested thing/,
			"an exact kind request does not accept a sibling kind",
		);
		assert.equal(prepared.size, 0, "an incompatible answer never starts making");
		assert.equal((await read(ada, request)).outcome, null);
		const outcome = await answer(ada, request, Basic.name);
		const thing = thingFrom(outcome);
		await eventually(
			() => made.get(thing),
			(by) => by !== undefined,
		);
		const by = { kind: "person", person: ada.person };
		assert.deepEqual(prepared.get(thing), by);
		assert.deepEqual(made.get(thing), by);
		assert.deepEqual(
			things().map((row) => row.thing),
			[thing],
		);
		assert.partialDeepStrictEqual(await store.placeOf(thing, context), { workspace, thing, kind: Basic.name });
		assert.partialDeepStrictEqual(await store.thing(thing, context), { madeBy: by, name: "New resource" });
		assert.partialDeepStrictEqual(await store.rolesAt(thing, context), [{ party: by, role: "admin" }]);
		assert.partialDeepStrictEqual(await read(ada, request), {
			outcome,
			answered: 1,
			yourAnswer: { kind: Basic.name, name: "New resource" },
		});
		assert.deepEqual(
			outcome?.kind === "resolved" && outcome.answers[0]?.answer,
			{ kind: Basic.name, name: "New resource" },
			"Make input is not persisted as a response",
		);
	});

	it("freezes people with Make for an interface and rejects an unrelated or currently forbidden choice", async (t) => {
		const { person, role, raise, read, answer, things } = await setup(t);
		const ada = await person("Ada");
		const bo = await person("Bo", "viewer");
		await assert.rejects(raise(ids.kind("test.request-thing.missing")), /no thing kind or interface/);
		const { request } = await raise(Resource.name);
		assert.equal((await read(ada, request)).eligible, 1);
		await role(bo, "editor");
		await refused(read(bo, request), "forbidden");
		await assert.rejects(answer(ada, request, Board.name), /does not match the requested thing/);
		await refused(answer(ada, request, Advanced.name), "forbidden", "needsEditor");
		assert.equal((await read(ada, request)).outcome, null);
		assert.deepEqual(things(), []);
		assert.ok(thingFrom(await answer(ada, request, Basic.name)));
	});

	it("revokes the response tick when a frozen recipient can no longer Make the requested kind", async (t) => {
		const { person, role, raise, as } = await setup(t);
		const ada = await person("Ada");
		const { request } = await raise(Basic.name);
		await as(ada, async (ctx) => assert.ok(await responder(request, ctx)));
		await role(ada, "viewer");
		await as(ada, async (ctx) => {
			const held = await ctx.get(Request, { request });
			assert.equal(held.answer, undefined, "losing Make revokes the response tick");
			assert.equal((await held.read?.({}, ctx))?.canAnswer, false);
		});
	});

	it("does not reinterpret an exact kind as an interface after a reload", async (t) => {
		const { w, person, raise, read, answer } = await setup(t);
		const ada = await person("Ada");
		const exact = await raise(Basic.name);
		const Replacement = kinds.interface("basic", { version: 1, ticks: {} });
		const Alternate = kinds.thing("alternate", {
			implements: Replacement,
			version: 1,
			input: Input,
			make: { atLeast: participant },
			ticks: {},
		});
		await w.reload(
			"request-thing-kinds",
			context,
			defineFacet((host) => {
				thingInterface(host, Replacement);
				thingServer(host, Alternate, { implement: () => ({}) });
			}),
		);
		assert.equal((await read(ada, exact.request)).canAnswer, false, "the former concrete kind is gone");
		const byInterface = await raise(Replacement.name);
		const rows = w.rows("requests");
		assert.deepEqual(JSON.parse(String(rows.find(({ request }) => request === exact.request)?.input)), {
			kind: Basic.name,
			category: "kind",
		});
		assert.deepEqual(JSON.parse(String(rows.find(({ request }) => request === byInterface.request)?.input)), {
			kind: Replacement.name,
			category: "interface",
		});
		assert.ok(thingFrom(await answer(ada, byInterface.request, Alternate.name)));
		assert.equal((await read(ada, exact.request)).outcome, null);
	});

	it("rechecks Make for the chosen kind at commit, even if the person can still make another implementation", async (t) => {
		const { person, role, raise, read, answer, things, block, deleted, made } = await setup(t);
		const ada = await person("Ada", "editor");
		const { request } = await raise(Resource.name);
		const gate = block("permission changes");
		const making = answer(ada, request, Advanced.name, { secret: "permission changes" });
		const rejected = refused(making, "forbidden", "mayNotMake");
		void rejected.catch(() => {});
		try {
			await gate.entered;
			await role(ada, "participant");
			assert.equal((await read(ada, request)).canAnswer, true);
		} finally {
			gate.release();
		}
		await rejected;
		await eventually(
			() => deleted.size,
			(n) => n === 1,
		);
		assert.deepEqual(things(), []);
		assert.equal(made.size, 0);
		assert.equal((await read(ada, request)).outcome, null);
		assert.ok(thingFrom(await answer(ada, request, Basic.name)));
	});

	it("bad Make input, a failing hook and a failed final write leave no thing or response", async (t) => {
		const { person, raise, read, answer, things, preparing, prepared, deleted, made } = await setup(t);
		const ada = await person("Ada");
		const { request } = await raise(Basic.name);
		await assert.rejects(answer(ada, request, Basic.name, {}), /input of test.request-thing.basic/);
		assert.equal(prepared.size, 0);
		preparing.set("fail in making", async () => {
			throw new Error("fixture making failed");
		});
		await assert.rejects(answer(ada, request, Basic.name, { secret: "fail in making" }), /fixture making failed/);
		const treeMake = TreeWrites.prototype.make;
		t.mock.method(
			TreeWrites.prototype,
			"make",
			async function (this: TreeWrites, ...args: Parameters<typeof treeMake>) {
				const result = await treeMake.call(this, ...args);
				if (args[1].name === "Fail after staging") throw new Error("fixture Make write failed");
				return result;
			},
		);
		await assert.rejects(
			answer(ada, request, Basic.name, { secret: "valid" }, "Fail after staging"),
			/fixture Make write failed/,
		);
		await eventually(
			() => deleted.size,
			(n) => n === 2,
		);
		assert.deepEqual(things(), [], "no thing survives a failed Make write");
		assert.equal(prepared.size, 0);
		assert.equal(made.size, 0);
		assert.partialDeepStrictEqual(
			await read(ada, request),
			{ outcome: null, answered: 0 },
			"no response survives a failed Make write",
		);
		assert.ok(thingFrom(await answer(ada, request, Basic.name)));
	});

	it("commits one thing and one response across two prepared competitors and replay after reopening", async (t) => {
		const { w, person, raise, read, answer, things, block, deleted, made, prepared, facets } = await setup(t);
		const ada = await person("Ada");
		const bo = await person("Bo");
		const { request } = await raise(Basic.name);
		const gateA = block("Ada secret");
		const gateB = block("Bo secret");
		const makingA = answer(ada, request, Basic.name, { secret: "Ada secret" });
		const makingB = answer(bo, request, Basic.name, { secret: "Bo secret" });
		const settled = Promise.allSettled([makingA, makingB]);
		try {
			await Promise.all([gateA.entered, gateB.entered]);
			assert.deepEqual(things(), []);
			assert.equal((await read(ada, request)).outcome, null);
		} finally {
			gateA.release();
			gateB.release();
		}
		const outcomes = await settled;
		const winners = outcomes.filter((attempt) => attempt.status === "fulfilled");
		assert.equal(winners.length, 1, "only one prepared completion stands");
		const winner = winners[0]!.value;
		const thing = thingFrom(winner);
		assert.deepEqual(
			things().map((row) => row.thing),
			[thing],
		);
		assert.deepEqual((await read(ada, request)).outcome, winner);
		await eventually(() => deleted.size === 1 && made.size === 1, Boolean);
		assert.deepEqual([...prepared.keys()], [thing], "the losing preparation was retired");

		await w.stop(context);
		const reopened = await world(context, facets, { at: w.path });
		try {
			await reopened.host.root(
				async (ctx) => {
					const held = await responder(request, ctx);
					await refused(
						held.answer({ answer: { kind: Basic.name, name: "Replay", input: { secret: "replay" } } }, ctx),
						"invalid",
						"requestSettled",
					);
				},
				context,
				{ principal: ada },
			);
			assert.deepEqual(
				reopened.rows("things").map((row) => row.thing),
				[thing],
			);
		} finally {
			await reopened.close(context);
		}
	});

	it("decline settles without making anything and a late answer cannot make a thing", async (t) => {
		const { person, raise, answer, asRespondent, prepared, things } = await setup(t);
		const ada = await person("Ada");
		const { request } = await raise(Basic.name);
		const outcome = await asRespondent(ada, request, (held, ctx) => held.decline({}, ctx));
		assert.partialDeepStrictEqual(outcome, { kind: "declined", by: ada.person });
		await refused(answer(ada, request, Basic.name), "invalid", "requestSettled");
		assert.equal(prepared.size, 0);
		assert.deepEqual(things(), []);
	});

	it("a Make decline rechecks expiry at commit", async (t) => {
		const { person, raise, read, asRespondent } = await setup(t);
		const ada = await person("Ada");
		const { request } = await raise(Basic.name);
		const { expiresAt } = await read(ada, request);
		const decline = RequestStore.prototype.decline;
		t.mock.method(
			RequestStore.prototype,
			"decline",
			async function (this: RequestStore, ...args: Parameters<typeof decline>) {
				const outcome = await decline.apply(this, args);
				t.mock.method(Date, "now", () => expiresAt);
				return outcome;
			},
		);
		await assert.rejects(
			asRespondent(ada, request, (held, ctx) => held.decline({}, ctx)),
			/This request has expired/,
			"decline past due at commit is refused",
		);
		assert.notEqual((await read(ada, request)).outcome?.kind, "declined");
	});

	it("expiry before commit leaves no thing and retires the preparation", async (t) => {
		const { person, raise, read, answer, things, deleted, made } = await setup(t);
		const ada = await person("Ada");
		const { request } = await raise(Basic.name);
		const { expiresAt } = await read(ada, request);
		const treeMake = TreeWrites.prototype.make;
		t.mock.method(
			TreeWrites.prototype,
			"make",
			async function (this: TreeWrites, ...args: Parameters<typeof treeMake>) {
				const result = await treeMake.call(this, ...args);
				// The thing and response are staged already, but the transaction has not committed yet.
				if (args[1].name === "Past deadline") t.mock.method(Date, "now", () => expiresAt);
				return result;
			},
		);
		await assert.rejects(
			answer(ada, request, Basic.name, { secret: "past deadline" }, "Past deadline"),
			/This request has expired/,
			"a request past due at commit cannot make a thing",
		);
		await eventually(
			() => deleted.size,
			(n) => n === 1,
		);
		await raise(Basic.name); // Wake the real deadline routine after moving the test clock.
		const view = await eventually(
			() => read(ada, request),
			(row) => row.outcome?.kind === "expired",
		);
		assert.equal(view.answered, 0);
		assert.deepEqual(things(), []);
		assert.equal(made.size, 0);
	});

	it("retries the worker invocation and projects only status and dates", async (t) => {
		const { w, person, raise, answer, read, as, session, worker, workspace } = await setup(t);
		const ada = await person("Ada");
		const invocation = "101";
		const raised = await raise(Basic.name, { invocation, prefill: { name: "Proposal" } });
		const { request } = raised;
		assert.deepEqual(raised, { request, status: "open" });
		assert.deepEqual(await raise(Basic.name, { invocation }), raised);
		assert.deepEqual((await read(ada, request)).input, {
			kind: Basic.name,
			category: "kind",
			prefill: { name: "Proposal" },
		});
		assert.ok(thingFrom(await answer(ada, request, Basic.name)));
		assert.deepEqual(await raise(Basic.name, { invocation }), { request, status: "resolved" });
		const { raisedAt, expiresAt, outcome } = await read(ada, request);
		await as(worker, async (ctx) => {
			await refused(ctx.get(Request, { request }), "forbidden");
			const ref = await ctx.get(SessionRequests, { session });
			const legacy = await ctx.get(SessionRequestsV1, { session });
			const row = await ref.read({ request }, ctx);
			assert.deepEqual(await legacy.read({ request }, ctx), row);
			assert.deepEqual(row, {
				request,
				type: ThingRequest.name,
				status: "resolved",
				raisedAt,
				expiresAt,
				closedAt: outcome?.at,
			});
		});
		assert.equal(w.rows("requests").length, 1);
		assert.partialDeepStrictEqual(w.rows("requests")[0], {
			request,
			session,
			workspace,
			origin: JSON.stringify({ conversation: "2", toolCall: "call_make" }),
		});
		assert.partialDeepStrictEqual(w.rows("request-conversations"), [
			{ request, conversation: "2", toolCall: "call_make", card: "pending", delivery: "pending" },
		]);
	});
});
