// `SessionAccess` served (target §9, "Reaching the worker"; ERNDL-1250 test 3): the asking rule (a person only about
// themselves, a session's worker only about its own session, the server about anyone); the answer is the caller's on
// the session's own agent thing with every tick its ticks give, following a grant and a withholding live; a plain
// workspace, a missing agent thing, an archived session and a private session's outsider answer `null`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type CallerKey,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	type SessionId,
	until,
} from "@earendil-works/p4/v1";
import { callerKey, SessionAccess } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { collected, within } from "../../../test/until.ts";
import { BY } from "../../things/test/kind-server.ts";
import { type SessionsServer, sessionsServer } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context);
});

afterEach(() => s.close());

/** Runs `fn` with `principal` holding `SessionAccess { session, callerKey: caller }`. */
function asking<T>(
	principal: P4Principal,
	session: SessionId,
	caller: CallerKey,
	fn: (answer: Reference<typeof SessionAccess>["answer"], ctx: Ctx<P4Principal>) => Promise<T>,
) {
	return s.n.host.root(
		async (ctx) =>
			fn((await ctx.get(SessionAccess, { session, callerKey: caller }, { readyTimeout: 500 })).answer, ctx),
		context,
		{ principal },
	);
}

describe("who may ask", () => {
	it("a person only about themselves, a worker only about its session, the server about anyone", async () => {
		const session = await s.session("Robot");
		const ann = await s.n.person("Ann");
		const leo = await s.n.person("Leo");
		await asking(ann, session, callerKey(ann), async () => {});
		await assert.rejects(asking(ann, session, callerKey(leo), async () => {}));
		await asking({ kind: "worker", session }, session, callerKey(ann), async () => {});
		await assert.rejects(
			asking({ kind: "worker", session: ids.session("other") }, session, callerKey(ann), async () => {}),
		);
		await asking({ kind: "server" }, session, callerKey(leo), async () => {});
	});
});

describe("the answer", () => {
	it("is the caller's on the agent thing with the closure, following the rows on it live", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		const party = { kind: "person", person: ann.person } as const;
		await asking({ kind: "server" }, session, callerKey(ann), async (answer, ctx) => {
			// An Editor from above: every tick of hers.
			assert.deepEqual(answer.value, { agentThing: agent, ticks: ["configure", "read", "send", "stop"] });
			await s.n.role(session, agent, party, "viewer");
			await until(answer, (value) => value?.ticks.join() === "read", within("a Viewer", ctx));
			await s.n.role(session, agent, party, "none");
			await until(answer, (value) => value === null, within("her None row", ctx));
			// A Participant: Read comes with Send and Stop.
			await s.n.role(session, agent, party, "participant");
			await until(answer, (value) => value?.ticks.join() === "read,send,stop", within("a Participant", ctx));
		});
	});

	it("is null for a plain workspace, an archived session and a private session's outsider", async () => {
		const ann = await s.n.person("Ann");
		const plain = await s.n.things.makeWorkspace(
			{ kind: ids.kind("p4.things.plain"), workspace: s.n.pi, name: "Plain", input: {}, by: BY },
			context,
		);
		// Asked about a workspace that is no session.
		await asking({ kind: "server" }, ids.session(plain), callerKey(ann), async (answer) =>
			assert.equal(answer.value, null),
		);
		const secret = await s.session("Secret", { shared: false });
		await asking({ kind: "server" }, secret, callerKey(ann), async (answer) => assert.equal(answer.value, null));
		const archived = await s.session("Archived");
		await s.n.things.setArchived({ parent: s.n.pi, workspace: archived, archived: true }, context);
		await asking({ kind: "server" }, archived, callerKey(ann), async (answer) => assert.equal(answer.value, null));
	});
});

describe("cost and memory", () => {
	it("costs a second caller's hold of one session no read; a released hold is collected", async () => {
		const session = await s.session("Robot");
		const [ann, leo] = [await s.n.person("Ann"), await s.n.person("Leo")];
		const runs = () => s.n.world.count("chord.query.runs");
		await asking(ann, session, callerKey(ann), async (answer, ctx) => {
			await until(answer, (value) => value !== undefined, within("Ann's answer", ctx));
		});
		const before = runs();
		let held: WeakRef<object> | undefined;
		await asking(leo, session, callerKey(leo), async (answer, ctx) => {
			await until(answer, (value) => value !== undefined, within("Leo's answer", ctx));
			held = new WeakRef(answer);
		});
		// The session's agent thing found once for the session (a keyed read), its answers from the World's memory.
		assert.equal(runs() - before, 0);
		assert.ok(await collected([held!]), "the released hold is collected");
	});
});
