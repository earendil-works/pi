// `OwnAgent` (target §9; ERNDL-1250 tests 7, 11 and 12's server side): admitted for the session's own worker only and
// only while the session is a workspace of the World (archived or removed: denied, how the worker learns its work
// ended; restored: admitted again), what its agents follow (the agent thing's desired values, live, and each
// conversation's own choices, a whole list), and its reports: the fence decided with the caller's own incarnation, the
// session's facts published once a report changed them; the naming from the first message: a session with its
// stand-in name is renamed, one renamed meanwhile keeps its name, and the stand-in goes either way (ERNDL-1593); the
// archive of the session as its agents' own act: made where their role in it gives Move (Editor, as made), refused
// where it doesn't (Viewer), nothing archived.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	type RefState,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { ModelProviderV2 } from "@earendil-works/pi-roam/v1/providers";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { ids, ROOT_CONVERSATION, within } from "@earendil-works/pi-roam/v1/testing";
import { RowFacts } from "../../../test/things/faults.ts";
import { collected } from "../../../test/until.ts";
import { OwnAgent, type Report } from "../own.ts";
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
	conversations: [],
	lastMessageAt: ids.epochMs(0),
	answeredAt: ids.epochMs(0),
	wakeAt: null,
	active: false,
});

/** Whether `state` is a denial. */
const denied = (state: RefState) => state.kind === "failed" && state.cause.kind === "denied";

/** Runs `fn` with `principal` holding session `session`'s `OwnAgent`. */
function holding<T>(
	principal: PiRoamPrincipal,
	session: SessionId,
	fn: (own: Reference<typeof OwnAgent>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
) {
	return s.n.host.root(async (ctx) => fn(await ctx.get(OwnAgent, { session }, { readyTimeout: 500 }), ctx), context, {
		principal,
	});
}

describe("who holds it", () => {
	it("admits the session's own worker only", async () => {
		const session = await s.session("Robot");
		await holding({ kind: "worker", session }, session, async (own) => assert.equal(own.state.value.kind, "live"));
		await assert.rejects(holding({ kind: "worker", session: ids.session("other") }, session, async () => {}));
		const ann = await s.n.person("Ann");
		await assert.rejects(holding(ann, session, async () => {}));
	});

	it("denies the worker once its session is archived, and admits it again once restored", async () => {
		const session = await s.session("Robot");
		await holding({ kind: "worker", session }, session, async (own, ctx) => {
			await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
			await until(own.state, denied, within("the denial", ctx));
			await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: false }, context);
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
	it("follow the agent thing's defaults live, and its choices as a whole list: a choice set and cleared", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		await holding({ kind: "worker", session }, session, async (own, ctx) => {
			assert.deepEqual(own.settings.value, { main: ROOT_CONVERSATION, model: null, location: null });
			await until(own.choices, (list) => list !== undefined && list.rows.length === 0, within("no choices", ctx));
			const model = { provider: ids.thing("p1", ModelProviderV2), model: ids.model("m1"), thinking: "low" } as const;
			await s.store.setModel({ agentThing: agent, model }, context);
			await until(own.settings, (value) => value?.model?.model === "m1", within("the default model", ctx));
			// The main conversation moved: its own choice; the move dropped: no choice of its own left.
			const location = { machine: ids.thing("box", MachineV1), folder: ids.folder("/w") };
			await s.store.moveLocation({ agentThing: agent, conversation: ROOT_CONVERSATION, location }, context);
			const choices = await until(own.choices, (list) => list?.rows.length === 1, within("the choice", ctx));
			assert.deepEqual(choices, { rows: [{ conversation: ROOT_CONVERSATION, location }], moreAfter: false });
			await s.store.moveLocation({ agentThing: agent, conversation: ROOT_CONVERSATION, location: null }, context);
			await until(own.choices, (list) => list?.rows.length === 0, within("the move dropped", ctx));
			assert.deepEqual(own.settings.value, { main: ROOT_CONVERSATION, model, location: null });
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
				assert.deepEqual(await own.report(whole(1), ctx), { kind: "stale" });
				s.current.set(session, s.n.host.incarnation);
				assert.deepEqual(await own.report(whole(1), ctx), { kind: "applied" });
			},
			context,
		);
	});

	it("publish a new session's first facts with its first report, also when idle", async () => {
		const session = await s.session("Robot");
		s.current.set(session, s.n.host.incarnation);
		await reports(session, [whole(1)]);
		assert.deepEqual((await worldFacts(session))?.summary, { run: "idle", busy: 0, answeredAt: 0, main: "1" });
	});

	it("publish the session's facts once they changed: working, then idle", async () => {
		const session = await s.session("Robot");
		s.current.set(session, s.n.host.incarnation);
		await reports(session, [whole(1, 2)]);
		const working = await worldFacts(session);
		assert.deepEqual(
			[working?.attention, working?.summary],
			["working", { run: "busy", busy: 2, answeredAt: 0, main: "1" }],
		);
		await reports(session, [{ kind: "changes", seq: 2, busy: 0, run: { kind: "idle" } }]);
		assert.equal((await worldFacts(session))?.attention, "none");
	});

	it("make a publication that failed with the next report, whatever it changed", async (t) => {
		const session = await s.session("Robot");
		s.current.set(session, s.n.host.incarnation);
		const refused = t.mock.method(RowFacts.prototype, "set", async () => {
			throw new Error("test: the summary's declaration changed");
		});
		const reported = t.mock.method(console, "error", () => {});
		await reports(session, [whole(1, 1)]);
		assert.equal(refused.mock.callCount(), 1);
		refused.mock.restore();
		reported.mock.restore();
		// Only the next wake: nothing listed changed, but the World still shows the old facts.
		await reports(session, [{ kind: "changes", seq: 2, wakeAt: null }]);
		assert.equal((await worldFacts(session))?.attention, "working");
	});

	it("write no facts for a change the World shows already (a subagent's activity)", async () => {
		const session = await s.session("Robot");
		s.current.set(session, s.n.host.incarnation);
		await reports(session, [whole(1)]);
		const before = s.n.count("chord.store.commits");
		const agent = {
			conversation: ids.conversation("7"),
			name: "sub",
			model: null,
			location: null,
			run: { kind: "idle" },
			lastActivityAt: ids.epochMs(9),
		} as const;
		await reports(session, [{ kind: "changes", seq: 2, conversations: [agent] }]);
		// One commit: the report's own (none on the things store).
		assert.equal(s.n.count("chord.store.commits") - before, 1);
	});
});

/** Session `session`'s worker reports `values` in order, each applied. */
async function reports(session: SessionId, values: readonly Report[]): Promise<void> {
	await asWorker(
		s,
		session,
		async (ctx) => {
			const own = await ctx.get(OwnAgent, { session });
			for (const value of values) assert.deepEqual(await own.report(value, ctx), { kind: "applied" });
		},
		context,
	);
}

/** Session `session`'s facts as the World holds them. */
async function worldFacts(session: SessionId) {
	const things = await s.n.host.get(Things, {}, context);
	return (await things.factsOf({ rows: [session] }, context))[0];
}

describe("naming from the first message (ERNDL-1593)", () => {
	/** Session `session`'s name in the World. */
	async function nameOf(session: SessionId): Promise<string | undefined> {
		return (await s.n.things.workspace(session, context))?.name;
	}

	it("renames a session that still has its stand-in, then waits no more", async () => {
		const session = await s.session("Session", { nameFromFirstMessage: true });
		await holding({ kind: "worker", session }, session, async (own, ctx) => {
			assert.equal(own.naming.value, true, "waits for its first message");
			await own.name({ name: "Fix the login bug" }, ctx);
			await until(own.naming, (naming) => !naming, within("no more naming", ctx));
		});
		assert.equal(await nameOf(session), "Fix the login bug");
	});

	it("keeps a name someone chose after the make: the stand-in is only cleared", async () => {
		const session = await s.session("Session", { nameFromFirstMessage: true });
		await s.n.things.renameWorkspace({ workspace: session, name: "Auth" }, context);
		await holding({ kind: "worker", session }, session, async (own, ctx) => {
			await own.name({ name: "Fix the login bug" }, ctx);
			await until(own.naming, (naming) => !naming, within("no more naming", ctx));
		});
		assert.equal(await nameOf(session), "Auth", "the person's name stays");
	});

	it("keeps the stand-in for a first message that gives no name, and waits no more", async () => {
		const session = await s.session("Session", { nameFromFirstMessage: true });
		await holding({ kind: "worker", session }, session, async (own, ctx) => {
			await own.name({ name: "" }, ctx);
			await until(own.naming, (naming) => !naming, within("no more naming", ctx));
		});
		assert.equal(await nameOf(session), "Session");
	});

	it("never renames a session named at its make, nor one already named: safe to repeat", async () => {
		const named = await s.session("Robot");
		await holding({ kind: "worker", session: named }, named, async (own, ctx) => {
			assert.equal(own.naming.value, false);
			await own.name({ name: "Something else" }, ctx);
		});
		assert.equal(await nameOf(named), "Robot");
		const session = await s.session("Session", { nameFromFirstMessage: true });
		await holding({ kind: "worker", session }, session, async (own, ctx) => {
			await own.name({ name: "First" }, ctx);
			await s.n.things.renameWorkspace({ workspace: session, name: "Session" }, context);
			await own.name({ name: "Second" }, ctx);
		});
		assert.equal(await nameOf(session), "Session", "a second naming finds no stand-in");
	});
});

describe("archiving the session as its agents", () => {
	/** Whether session `session` is archived now. */
	async function archived(session: SessionId): Promise<boolean | undefined> {
		const things = await s.n.host.get(Things, {}, context);
		return (await things.archivedOf({ workspaces: [session] }, context))[0]?.archived;
	}

	it("archives the session where its agents' role gives Move: Editor, as made", async () => {
		const session = await s.session("Robot");
		await holding({ kind: "worker", session }, session, async (own, ctx) => {
			await own.archive({}, ctx);
			await until(own.state, denied, within("the worker denied", ctx));
		});
		assert.equal(await archived(session), true);
	});

	it("refuses where their role gives no Move: Viewer, nothing archived", async () => {
		const session = await s.session("Robot");
		const by = { kind: "plugin", plugin: ids.plugin("test.roles") } as const;
		const agents = { kind: "agent", session } as const;
		await s.n.things.setRole({ workspace: session, party: agents, role: "viewer", source: by, by }, context);
		await holding({ kind: "worker", session }, session, async (own, ctx) => {
			await assert.rejects(
				own.archive({}, ctx),
				/your role in this session gives no Move: you may not archive it/,
				"refused without Move in the session",
			);
		});
		assert.equal(await archived(session), false);
	});
});

describe("memory", () => {
	it("lets go of a released hold of the worker's object", async () => {
		const session = await s.session("Robot");
		let held: WeakRef<object> | undefined;
		await asWorker(
			s,
			session,
			async (ctx) => {
				const own = await ctx.get(OwnAgent, { session });
				await until(own.settings, (value) => value !== null, within("the settings", ctx));
				held = new WeakRef(own);
			},
			context,
		);
		assert.ok(await collected([held!]), "the released hold is collected");
	});
});
