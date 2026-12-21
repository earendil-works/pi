// Answers through the public Request and Inbox. Cases share one world but have separate workspaces, people and requests.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
	Question,
	type Reference,
	Request,
	type RequestId,
	RequestInbox,
	type Rung,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, refused, type TestThings, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { refusalKey } from "../../src/things/messages.ts";
import { TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

type Person = Extract<PiRoamPrincipal, { kind: "person" }>;

const BY = { kind: "plugin", plugin: ids.plugin("test.request-answer") } as const;
const INPUT = { question: "Ship now?", choices: ["Yes", "Later"] };
const YES = { text: "Yes" };
const LATER = { text: "Later" };
const OPEN_PAGE = { closed: false, limit: 10 };
const CLOSED_PAGE = { closed: true, limit: 10 };
let w: World;
let store: TestThings;
let things: Reference<typeof Things>;

async function place(name: string) {
	const workspace = await store.makeWorkspace(
		{ workspace: store.pi, kind: TestArea.name, name, input: {}, by: BY },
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
	const raise = (options: { key?: string } = {}) =>
		raiseAsServer(things, Question, { workspace, by: BY, input: INPUT, why: "Release ready", ...options }, context);
	return { person, role, raise };
}

function asPerson<T>(principal: Person, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return w.host.root(act, context, { principal });
}

async function responder(ctx: Ctx<PiRoamPrincipal>, request: RequestId) {
	const held = withTicks(await ctx.get(Request, { request }), "respond");
	assert.ok(held);
	return held;
}

function answer(principal: Person, request: RequestId, answer: { text: string }) {
	return asPerson(principal, async (ctx) => (await responder(ctx, request)).answer({ answer }, ctx));
}

function read(principal: Person, request: RequestId) {
	return asPerson(principal, async (ctx) => {
		const held = withTicks(await ctx.get(Request, { request }), "view");
		assert.ok(held);
		return held.read({}, ctx);
	});
}

describe("Request.answer", () => {
	before(async () => {
		w = await world(context);
		store = await thingsStore(w.host, context);
		things = await w.host.get(Things, {}, context);
	});
	after(() => w?.close(context));

	it("settles with the chosen answer and invalidates the other recipient's Inbox", async () => {
		const { person, raise } = await place("Release decision");
		const ada = await person("Ada");
		const bo = await person("Bo");
		const key = { key: "release" };
		const { request } = await raise(key);
		const outcome = await asPerson(bo, async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			const watching = await inbox.revision.watch(ctx);
			try {
				const before = await until(
					inbox.revision,
					(value) => value !== "",
					within("waiting request revision", ctx),
				);
				assert.equal(await inbox.count({}, ctx), 1);
				assert.partialDeepStrictEqual((await inbox.page(OPEN_PAGE, ctx)).rows, [{ request, canAnswer: true }]);

				const settled = await answer(ada, request, YES);
				assert.partialDeepStrictEqual(settled, { request, kind: "resolved", result: YES });
				await until(inbox.revision, (value) => value !== before, within("settled request revision", ctx));
				assert.equal(await inbox.count({}, ctx), 0);
				assert.deepEqual((await inbox.page(OPEN_PAGE, ctx)).rows, []);
				const { rows } = await inbox.page(CLOSED_PAGE, ctx);
				assert.equal(rows.length, 1);
				assert.partialDeepStrictEqual(rows[0], {
					request,
					outcome: settled,
					answered: 1,
					canAnswer: false,
					youAnswered: false,
				});
				return settled;
			} finally {
				await watching.stop();
			}
		});
		assert.partialDeepStrictEqual(await read(ada, request), { outcome, yourAnswer: YES, youAnswered: true });
		assert.deepEqual(await raise(key), { request, status: outcome });
	});

	it("refuses an unoffered choice without recording a response", async () => {
		const { person, raise } = await place("Choice validation");
		const ada = await person("Ada");
		const { request } = await raise();
		const before = await read(ada, request);
		await assert.rejects(
			answer(ada, request, { text: "Never" }),
			(error) => isChordError(error, "invalid") && refusalKey(error) === "requestChooseAnswer",
		);
		assert.deepEqual(await read(ada, request), before);
		await asPerson(ada, async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			assert.equal(await inbox.count({}, ctx), 1);
			assert.deepEqual((await inbox.page(OPEN_PAGE, ctx)).rows, [before]);
			assert.deepEqual((await inbox.page(CLOSED_PAGE, ctx)).rows, []);
		});
	});

	it("settles only one of two racing eligible answers", async () => {
		const { person, raise } = await place("Racing answers");
		const ada = await person("Ada");
		const bo = await person("Bo");
		const { request } = await raise();
		const [first, second] = await asPerson(ada, async (adaCtx) => {
			const adaHold = await responder(adaCtx, request);
			return asPerson(bo, async (boCtx) => {
				const boHold = await responder(boCtx, request);
				return Promise.allSettled([
					adaHold.answer({ answer: YES }, adaCtx),
					boHold.answer({ answer: LATER }, boCtx),
				]);
			});
		});
		const won = first.status === "fulfilled" ? first : second;
		const lost = first.status === "fulfilled" ? second : first;
		const personWhoWon = first.status === "fulfilled" ? ada : bo;
		const choice = first.status === "fulfilled" ? YES : LATER;
		assert.ok(won.status === "fulfilled");
		assert.ok(lost.status === "rejected");
		assert.ok(isChordError(lost.reason, "invalid"));
		assert.equal(refusalKey(lost.reason), "requestSettled");
		assert.partialDeepStrictEqual(won.value, { request, kind: "resolved", result: choice });
		const { outcome, answered, answers } = await read(bo, request);
		assert.deepEqual(outcome, won.value);
		assert.equal(answered, 1);
		assert.equal(answers?.length, 1);
		assert.partialDeepStrictEqual(answers?.[0], { person: personWhoWon.person, answer: choice });
	});

	it("rechecks an answer racing demotion and removes respond from the same hold", async () => {
		const { person, role, raise } = await place("Demotion");
		const ada = await person("Ada");
		const { request } = await raise();
		await asPerson(ada, async (ctx) => {
			const held = withTicks(await ctx.get(Request, { request }), "view", "respond");
			assert.ok(held);
			const respond = held.answer;
			// Queue the role write first. Admission can cancel the old call before the store rechecks it.
			const demoted = role(ada, "viewer");
			const rejected = assert.rejects(
				respond({ answer: YES }, ctx),
				(error) =>
					isChordError(error, "forbidden") ||
					(isChordError(error, "unavailable") && error.message.endsWith(": its admission changed")),
			);
			await Promise.all([demoted, rejected]);
			await until(
				held.state,
				(state) => state.kind === "live" && !held.granted.has("respond"),
				within("respond revoked", ctx),
			);
			assert.equal(held.answer, undefined);
			await refused(respond({ answer: YES }, ctx));
			assert.partialDeepStrictEqual(await held.read({}, ctx), { canAnswer: false, answered: 0, outcome: null });
		});
	});

	it("does not give a newly promoted person access to a request raised before promotion", async () => {
		const { person, role, raise } = await place("Fixed recipients");
		await person("Ada");
		const bo = await person("Bo", "viewer");
		const { request } = await raise();
		await role(bo, "participant");
		await refused(read(bo, request));
		const fresh = await raise();
		await asPerson(bo, async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			assert.equal(await inbox.count({}, ctx), 1);
			const { rows } = await inbox.page(OPEN_PAGE, ctx);
			assert.equal(rows.length, 1);
			assert.partialDeepStrictEqual(rows[0], { request: fresh.request, canAnswer: true });
		});
	});
});
