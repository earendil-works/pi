// The session's row facts (target §9, "The session's row facts"; ERNDL-1250 test 11): derived from the agent thing's
// row (last active at its newest message, else its making; failed, waiting for someone, working, or nothing; the
// summary without a failure's detail), compared field by field; a report that changes nothing listed publishes
// nothing; the start pass publishes only the stale rows (a crash between a report's commit and its publication heals
// at the next start), skips an archived session until it is restored, and reads the World's facts with no SQL.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, MAIN_CONVERSATION } from "@earendil-works/p4/v1";
import { Things } from "@earendil-works/p4/v1/server";
import type { AgentInfo, RunState } from "../contract.ts";
import { factsOf, healFacts, sameFacts } from "../facts.ts";
import { type SessionsServer, sessionsServer } from "./sessions.ts";

const ROW = { createdAt: 10, lastMessage: 0, run: { kind: "idle" } as RunState, busy: 0, waiting: 0, answeredAt: 0 };

describe("the facts of a row", () => {
	it("are last active at the newest message, else at the making", () => {
		assert.equal(factsOf(ROW).touchedAt, 10);
		assert.equal(factsOf({ ...ROW, lastMessage: 30 }).touchedAt, 30);
	});

	it("ask for attention: failed, else needs you, else working, else none", () => {
		const failed: RunState = { kind: "failed", reason: "model_error", detail: "the transcript's words" };
		assert.equal(factsOf({ ...ROW, run: failed, waiting: 1, busy: 1 }).attention, "failed");
		assert.equal(factsOf({ ...ROW, waiting: 1, busy: 1 }).attention, "needs-you");
		assert.equal(factsOf({ ...ROW, busy: 1 }).attention, "working");
		assert.equal(factsOf(ROW).attention, "none");
	});

	it("summarize the run with its reason, never a failure's detail", () => {
		const failed: RunState = { kind: "failed", reason: "model_error", detail: "the transcript's words" };
		assert.deepEqual(factsOf({ ...ROW, run: failed, busy: 2, answeredAt: 7 }).summary, {
			run: "failed",
			reason: "model_error",
			busy: 2,
			answeredAt: 7,
		});
		assert.deepEqual(factsOf({ ...ROW, run: { kind: "stopped" } }).summary, {
			run: "stopped",
			busy: 0,
			answeredAt: 0,
		});
	});

	it("are compared field by field", () => {
		assert.ok(sameFacts(factsOf(ROW), factsOf({ ...ROW })));
		assert.ok(!sameFacts(factsOf(ROW), factsOf({ ...ROW, answeredAt: 1 })));
		assert.ok(!sameFacts(factsOf(ROW), factsOf({ ...ROW, run: { kind: "failed", reason: "x" } })));
	});
});

describe("publishing", () => {
	let s: SessionsServer;

	beforeEach(async () => {
		s = await sessionsServer(context);
	});

	afterEach(() => s.close());

	/** A conversation as a report names it. */
	const conversation = (key: string, lastActivity: number): AgentInfo => ({
		conversation: key,
		name: key,
		model: null,
		location: null,
		run: { kind: "idle" },
		lastActivity,
	});

	it("a report changing only a subagent's activity changes no facts", async () => {
		const session = await s.session("Robot");
		s.current.set(session, "w1");
		const first = await s.store.report(
			{
				session,
				incarnation: "w1",
				report: {
					kind: "whole",
					seq: 1,
					run: { kind: "idle" },
					busy: 0,
					agents: [conversation(MAIN_CONVERSATION, 1)],
					lastMessage: 0,
					answeredAt: 0,
					wakeAt: null,
				},
			},
			context,
		);
		assert.equal(first.facts, null);
		const busy = await s.store.report(
			{ session, incarnation: "w1", report: { kind: "changes", seq: 2, busy: 1, run: { kind: "busy" } } },
			context,
		);
		assert.equal(busy.facts?.attention, "working");
		const quiet = await s.store.report(
			{ session, incarnation: "w1", report: { kind: "changes", seq: 3, agents: [conversation("5", 9)] } },
			context,
		);
		assert.equal(quiet.facts, null);
	});

	it("the start pass heals a row a crash left stale, rewrites nothing else, and reads no SQL for the World's", async () => {
		const things = await s.n.host.get(Things, {}, context);
		const [robot, other] = [await s.session("Robot"), await s.session("Other")];
		// The first pass publishes every session's first facts; a second finds nothing stale.
		await healFacts(s.store, things, context);
		assert.equal(await healFacts(s.store, things, context), 0);
		// A report committed, its publication lost (the store alone: no `OwnAgent` to publish).
		s.current.set(robot, "w1");
		await s.store.report(
			{
				session: robot,
				incarnation: "w1",
				report: {
					kind: "whole",
					seq: 1,
					run: { kind: "busy" },
					busy: 1,
					agents: [],
					lastMessage: 50,
					answeredAt: 0,
					wakeAt: null,
				},
			},
			context,
		);
		assert.equal(await healFacts(s.store, things, context), 1);
		const facts = await things.factsOf({ rows: [robot, other] }, context);
		assert.deepEqual(
			facts.map(({ row, touchedAt, attention }) => [row, touchedAt, attention]),
			[
				[robot, 50, "working"],
				[other, facts[1]!.touchedAt, "none"],
			],
		);
		const runs = s.n.count("chord.query.runs");
		await things.factsOf({ rows: [robot, other] }, context);
		assert.equal(s.n.count("chord.query.runs"), runs);
	});

	it("the start pass skips an archived session and heals it at the first pass after its restore", async () => {
		const things = await s.n.host.get(Things, {}, context);
		const robot = await s.session("Robot");
		await healFacts(s.store, things, context);
		await s.n.things.setArchived({ parent: s.n.pi, thing: robot, archived: true }, context);
		s.current.set(robot, "w1");
		await s.store.report(
			{
				session: robot,
				incarnation: "w1",
				report: {
					kind: "whole",
					seq: 1,
					run: { kind: "busy" },
					busy: 1,
					agents: [],
					lastMessage: 50,
					answeredAt: 0,
					wakeAt: null,
				},
			},
			context,
		);
		assert.equal(await healFacts(s.store, things, context), 0);
		await s.n.things.setArchived({ parent: s.n.pi, thing: robot, archived: false }, context);
		assert.equal(await healFacts(s.store, things, context), 1);
	});
});
