// `OwnAgent` (target §9; ERNDL-1250 tests 7, 11 and 12's server side): admitted for the session's own worker only and
// only while the session is a workspace of the World (archived or removed: denied, how the worker learns its work
// ended; restored: admitted again), the settings its agents follow (the agent thing's desired values and each
// conversation's own choices, live), and its reports: the fence decided with the caller's own incarnation, the
// session's facts published once a report changed them.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	MAIN_CONVERSATION,
	type P4Principal,
	type Reference,
	type RefState,
	until,
} from "@earendil-works/p4/v1";
import { Things } from "@earendil-works/p4/v1/server";
import { within } from "../../../test/until.ts";
import { OwnAgent, type Report } from "../contract.ts";
import { asWorker, type SessionsServer, sessionsServer } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context);
});

afterEach(() => s.close());

/** A whole report of `seq` with `busy` conversations at work. */
const whole = (seq: number, busy = 0): Report => ({
	kind: "whole",
	seq,
	run: busy > 0 ? { kind: "busy" } : { kind: "idle" },
	busy,
	agents: [],
	lastMessage: 0,
	answeredAt: 0,
	wakeAt: null,
});

/** Whether `state` is a denial. */
const denied = (state: RefState) => state.kind === "failed" && state.cause.kind === "denied";

/** Runs `fn` with `principal` holding session `session`'s `OwnAgent`. */
function holding<T>(
	principal: P4Principal,
	session: string,
	fn: (own: Reference<typeof OwnAgent>, ctx: Ctx<P4Principal>) => Promise<T>,
) {
	return s.n.host.root(async (ctx) => fn(await ctx.get(OwnAgent, { session }, { readyTimeout: 500 }), ctx), context, {
		principal,
	});
}

describe("who holds it", () => {
	it("admits the session's own worker only", async () => {
		const session = await s.session("Robot");
		await holding({ kind: "worker", session }, session, async (own) => assert.equal(own.state.value.kind, "live"));
		await assert.rejects(holding({ kind: "worker", session: "other" }, session, async () => {}));
		const ann = await s.n.person("Ann");
		await assert.rejects(holding(ann, session, async () => {}));
	});

	it("denies the worker once its session is archived, and admits it again once restored", async () => {
		const session = await s.session("Robot");
		await holding({ kind: "worker", session }, session, async (own, ctx) => {
			await s.n.things.setArchived({ parent: s.n.pi, thing: session, archived: true }, context);
			await until(own.state, denied, within("the denial", ctx));
			await s.n.things.setArchived({ parent: s.n.pi, thing: session, archived: false }, context);
			await until(own.state, (state) => state.kind === "live", within("the admission", ctx));
		});
	});

	it("denies the worker once its session is removed", async () => {
		const session = await s.session("Robot");
		await holding({ kind: "worker", session }, session, async (own, ctx) => {
			await s.n.things.removeWorkspace({ workspace: session }, context);
			await until(own.state, denied, within("the denial", ctx));
		});
	});
});

describe("the settings", () => {
	it("follow the agent thing's choices live", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		await holding({ kind: "worker", session }, session, async (own, ctx) => {
			assert.deepEqual(own.settings.value, { model: null, location: null, conversations: [] });
			const model = { provider: "p1", model: "m1", thinking: "low" } as const;
			await s.store.setModel({ agent, model }, context);
			await s.store.setCompaction({ agent, conversation: MAIN_CONVERSATION, compaction: null }, context);
			const settings = await until(
				own.settings,
				(value) => value?.model !== null && value?.conversations.length === 1,
				within("the choices", ctx),
			);
			assert.deepEqual(settings, {
				model,
				location: null,
				conversations: [{ conversation: MAIN_CONVERSATION, compaction: null }],
			});
		});
	});
});

describe("reports", () => {
	it("are fenced by the caller's own incarnation", async () => {
		const session = await s.session("Robot");
		await asWorker(
			s,
			session,
			async (ctx) => {
				const own = await ctx.get(OwnAgent, { session });
				assert.equal(await own.report(whole(1), ctx), "stale");
				s.current.set(session, s.n.host.incarnation);
				assert.equal(await own.report(whole(1), ctx), "applied");
			},
			context,
		);
	});

	it("publish the session's facts once they changed", async () => {
		const session = await s.session("Robot");
		s.current.set(session, s.n.host.incarnation);
		const things = await s.n.host.get(Things, {}, context);
		await asWorker(
			s,
			session,
			async (ctx) => {
				const own = await ctx.get(OwnAgent, { session });
				await own.report(whole(1, 2), ctx);
			},
			context,
		);
		const [facts] = await things.factsOf({ rows: [session] }, context);
		assert.deepEqual([facts?.attention, facts?.summary], ["working", { run: "busy", busy: 2, answeredAt: 0 }]);
	});
});
