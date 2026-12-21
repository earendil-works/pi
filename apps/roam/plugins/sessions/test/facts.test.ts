// The session's row facts (target §9, "The session's row facts"; ERNDL-1250 test 11): derived from the agent thing's
// row (last active at its newest message, else its making; failed, working, or nothing; the summary without a failure's
// detail, its main conversation's key, version 1's read with the root's), compared field by field; a move of the main
// conversation is published as a report's change is; the start pass runs at the plugin's start (a crash between a report's commit and
// its publication heals then), asks only for the stale rows, reads the World's facts with no SQL, never writes an older
// row's facts over a report's (each publication reads the row at its own turn), and skips an archived session until it
// is restored. A report's own publications: own-agent.test.ts.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type SessionId,
	type ThingOrWorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { AgentKind, ROOT_MAIN, type RunState, SessionSummary } from "../contract.ts";
import { FactsPublisher, factsOf, healFacts, sameFacts } from "../facts.ts";
import { OwnAgent, type Report } from "../own.ts";
import { asWorker, SESSIONS, type SessionsServer, sessionsServer } from "./sessions.ts";

const ROW = {
	createdAt: ids.epochMs(10),
	lastMessageAt: ids.epochMs(0),
	run: { kind: "idle" } as RunState,
	busy: 0,
	answeredAt: ids.epochMs(0),
	main: ROOT_MAIN,
};

describe("the facts of a row", () => {
	it("are last active at the newest message, else at the making", () => {
		assert.equal(factsOf(ROW).touchedAt, 10);
		assert.equal(factsOf({ ...ROW, lastMessageAt: ids.epochMs(30) }).touchedAt, 30);
	});

	it("ask for attention: failed, else working, else none", () => {
		const failed: RunState = { kind: "failed", reason: "model_error", detail: "the transcript's words" };
		assert.equal(factsOf({ ...ROW, run: failed, busy: 1 }).attention, "failed");
		assert.equal(factsOf({ ...ROW, busy: 1 }).attention, "working");
		assert.equal(factsOf(ROW).attention, "none");
	});

	it("summarize the run with its reason, never a failure's detail", () => {
		const failed: RunState = { kind: "failed", reason: "model_error", detail: "the transcript's words" };
		assert.deepEqual(factsOf({ ...ROW, run: failed, busy: 2, answeredAt: ids.epochMs(7) }).summary, {
			run: "failed",
			reason: "model_error",
			busy: 2,
			answeredAt: 7,
			main: "1",
		});
		assert.deepEqual(factsOf({ ...ROW, run: { kind: "stopped" } }).summary, {
			run: "stopped",
			busy: 0,
			answeredAt: 0,
			main: "1",
		});
	});

	it("are compared field by field", () => {
		assert.ok(sameFacts(factsOf(ROW), factsOf({ ...ROW })));
		assert.ok(!sameFacts(factsOf(ROW), factsOf({ ...ROW, answeredAt: ids.epochMs(1) })));
		assert.ok(!sameFacts(factsOf(ROW), factsOf({ ...ROW, run: { kind: "failed", reason: "x" } })));
		assert.ok(!sameFacts(factsOf(ROW), factsOf({ ...ROW, main: "2" as ConversationKey })));
	});

	it("read a version 1 summary stored before `main` with the root conversation as its main", () => {
		const stored = { run: "idle", busy: 0, answeredAt: 5 };
		const { migrate } = SessionSummary;
		assert.ok(migrate !== undefined, "version 2 migrates version 1");
		assert.deepEqual(migrate(stored, 1), { ...stored, main: ROOT_MAIN });
	});
});

describe("a main conversation moved", () => {
	it("is published with the session's summary, as a report's change is", async () => {
		const s = await sessionsServer(context);
		try {
			const robot = await s.session("Robot");
			const agent = await s.agentOf(robot);
			const things = await s.n.host.get(Things, {}, context);
			const facts = async () =>
				((await things.factsOf({ rows: [robot] }, context))[0]?.summary ?? null) as {
					readonly main?: string;
				} | null;
			// A new session shows no summary until its first report or start pass: the move publishes it.
			assert.equal(await facts(), null);
			const moved = ids.conversation("7");
			await s.n.host.root(
				async (ctx) =>
					(await ctx.get(AgentKind.contract, { workspace: robot, thing: agent })).setMain!(
						{ conversation: moved },
						ctx,
					),
				context,
			);
			assert.equal((await facts())?.main, moved, "published before setMain answered");
		} finally {
			await s.close();
		}
	});
});

describe("the start pass", () => {
	let s: SessionsServer;

	beforeEach(async () => {
		s = await sessionsServer(context);
	});

	afterEach(() => s.close());

	/** Session `session`'s worker `w1` reports a busy run, committed only (no publication: as when the server died). */
	async function committedBusy(session: SessionId): Promise<void> {
		s.current.set(session, "w1");
		const report: Report = {
			kind: "whole",
			seq: 1,
			run: { kind: "busy" },
			busy: 1,
			conversations: [],
			lastMessageAt: ids.epochMs(50),
			answeredAt: ids.epochMs(0),
			wakeAt: null,
			active: false,
		};
		assert.deepEqual(await s.store.report({ session, incarnation: "w1", report }, context), { kind: "applied" });
	}

	/** Publishes as the facts object does (one at a time per session, the row read at its turn). */
	async function publish(session: SessionId): Promise<void> {
		await (await s.n.host.get(FactsPublisher, {}, context)).publish({ session }, context);
	}

	/** Session `session`'s facts as the World holds them. */
	async function facts(session: SessionId) {
		const things = await s.n.host.get(Things, {}, context);
		return (await things.factsOf({ rows: [session] }, context))[0];
	}

	it("runs at the plugin's start: a crash between a report's commit and its publication heals then", async () => {
		const robot = await s.session("Robot");
		await committedBusy(robot);
		await s.n.world.reload(SESSIONS, context);
		await eventually(
			() => facts(robot),
			(found) => found?.attention === "working",
		);
	});

	it("asks only for the stale rows, and reads the World's facts with no SQL", async () => {
		const things = await s.n.host.get(Things, {}, context);
		const [robot, other] = [await s.session("Robot"), await s.session("Other")];
		// The first pass publishes every session's first facts; a second finds nothing stale.
		await healFacts(s.store, things, publish, context);
		assert.equal(await healFacts(s.store, things, publish, context), 0);
		await committedBusy(robot);
		assert.equal(await healFacts(s.store, things, publish, context), 1);
		assert.deepEqual([(await facts(robot))?.touchedAt, (await facts(robot))?.attention], [50, "working"]);
		assert.equal((await facts(other))?.attention, "none");
		const runs = s.n.count("chord.query.runs");
		await things.factsOf({ rows: [robot, other] }, context);
		assert.equal(s.n.count("chord.query.runs"), runs);
	});

	it("never writes an older row's facts over a report's that landed while it compared", async () => {
		const robot = await s.session("Robot");
		s.current.set(robot, s.n.host.incarnation);
		const things = await s.n.host.get(Things, {}, context);
		// The pass reads A's row (idle), then waits in its read of the World while a live report lands and publishes.
		const reading = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		const gated = {
			factsOf: async (args: { rows: ThingOrWorkspaceId[] }, ctx: Context) => {
				reading.resolve();
				await go.promise;
				return things.factsOf(args, ctx);
			},
			setFacts: things.setFacts,
		} as unknown as typeof things;
		const healing = healFacts(s.store, gated, publish, context);
		await reading.promise;
		await asWorker(
			s,
			robot,
			async (ctx) => {
				const report: Report = {
					kind: "whole",
					seq: 1,
					run: { kind: "busy" },
					busy: 1,
					conversations: [],
					lastMessageAt: ids.epochMs(0),
					answeredAt: ids.epochMs(0),
					wakeAt: null,
					active: false,
				};
				assert.deepEqual(await (await ctx.get(OwnAgent, { session: robot })).report(report, ctx), {
					kind: "applied",
				});
			},
			context,
		);
		assert.equal((await facts(robot))?.attention, "working");
		go.resolve();
		await healing;
		assert.equal((await facts(robot))?.attention, "working");
	});

	it("skips an archived session and heals it at the first pass after its restore", async () => {
		const things = await s.n.host.get(Things, {}, context);
		const robot = await s.session("Robot");
		await healFacts(s.store, things, publish, context);
		await s.n.things.setArchived({ parent: s.n.pi, workspace: robot, archived: true }, context);
		await committedBusy(robot);
		assert.equal(await healFacts(s.store, things, publish, context), 0);
		await s.n.things.setArchived({ parent: s.n.pi, workspace: robot, archived: false }, context);
		assert.equal(await healFacts(s.store, things, publish, context), 1);
		assert.equal((await facts(robot))?.attention, "working");
	});
});
