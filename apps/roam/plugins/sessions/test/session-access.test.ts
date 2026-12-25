// `SessionAccess` served (target §9, "Reaching the worker"; ERNDL-1250 test 3): the asking rule (a person only about
// themselves, a session's worker only about its own session, the server about anyone); the answer is the caller's on
// the session's own agent thing with every tick its ticks give, from the caller's rung there, following a row change
// live; a workspace, a missing agent thing, an archived session and a private session's outsider answer `null`.
// ERNDL-1503's own case: a group's Editor row on a project gives its members every Editor tick in the sessions below
// (Send, Stop and Configure on the agent; make, move and rename in the session); a lower row of theirs in the session
// lowers them there; a private session keeps them out unless an Admin row from above passes.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type CallerKey,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	type Party,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type Reference,
	type SessionId,
	sessionOf,
	until,
	viewer,
	type Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, Place, within } from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { BOARD, Board } from "../../../test/things/kinds.ts";
import { collected } from "../../../test/until.ts";
import { SessionToolsKind, SessionWorkspace } from "../contract.ts";
import { onWorkspace as holding, type SessionsServer, sessionsServer, workspaceMethods } from "./sessions.ts";

/**
 * An `override` kind (one per place), made by Editors: the only kind a session offers them in "a make that takes the
 * maker's last Make".
 */
const One = plugin("test").thing("one", {
	version: 1,
	make: { atLeast: editor },
	override: true,
	ticks: { read: { label: { namespace: "test", key: "read", params: [] }, atLeast: viewer } },
});

/** The plugin serving `One`. */
const ONE_FACET: PluginFacet<PiRoamPrincipal> = {
	name: "test-one",
	facet: defineFacet((host) => thingServer(host, One, { implement: () => ({}) })),
};

let s: SessionsServer;

beforeEach(async () => {
	// The board kind beside: a session offers its Editors something to make (session defaults never: they shape only
	// sessions made below their place).
	s = await sessionsServer(context, [BOARD]);
});

afterEach(() => s.close());

/** Runs `fn` with `principal` holding `SessionAccess { session, callerKey: caller }`. */
function asking<T>(
	principal: PiRoamPrincipal,
	session: SessionId,
	caller: CallerKey,
	fn: (answer: Reference<typeof SessionAccess>["answer"], ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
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
			assert.deepEqual(answer.value, { agentThing: agent, ticks: ["archive", "configure", "read", "send", "stop"] });
			await s.n.role(session, agent, party, "viewer");
			await until(answer, (value) => value?.ticks.join() === "read", within("a Viewer", ctx));
			await s.n.role(session, agent, party, "none");
			await until(answer, (value) => value === null, within("her None row", ctx));
			// A Participant: Read comes with Send, Stop and Archive.
			await s.n.role(session, agent, party, "participant");
			await until(answer, (value) => value?.ticks.join() === "archive,read,send,stop", within("a Participant", ctx));
		});
	});

	it("is null for a workspace, an archived session and a private session's outsider", async () => {
		const ann = await s.n.person("Ann");
		const area = await s.n.things.makeWorkspace(
			{ kind: Place.name, workspace: s.n.pi, name: "Area", input: {}, by: BY },
			context,
		);
		// Asked about a workspace that is no session.
		await asking({ kind: "server" }, ids.session(area), callerKey(ann), async (answer) =>
			assert.equal(answer.value, null),
		);
		const secret = await s.session("Secret", { shared: false });
		await asking({ kind: "server" }, secret, callerKey(ann), async (answer) => assert.equal(answer.value, null));
		const archived = await s.session("Archived");
		await s.n.things.setArchived({ parent: s.n.pi, workspace: archived, archived: true }, context);
		await asking({ kind: "server" }, archived, callerKey(ann), async (answer) => assert.equal(answer.value, null));
	});
});

/** Runs `fn` as `principal` holding `workspace`'s `Workspace`. */
const onWorkspace = <T>(
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	fn: (ref: Reference<typeof Workspace>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
) => holding(s, principal, workspace, fn, context);

describe("ERNDL-1503's own case: a group's Editor row on a project", () => {
	it("gives Kim, in the group, every Editor tick in a session another made below: the agent's and the place's", async () => {
		const things = s.n.things;
		const p = await things.makeWorkspace(
			{ kind: Place.name, workspace: s.n.pi, name: "P", input: {}, by: BY },
			context,
		);
		const person = await things.createPerson({ name: "Kim", madeBy: BY }, context);
		const kim = { kind: "person", person, name: "Kim" } as const;
		const g: Party = {
			kind: "group",
			group: await things.makeGroup({ name: "G", managedBy: { kind: "people" } }, context),
		};
		await things.addToGroup({ group: g.group, person, source: BY }, context);
		await s.n.role(p, p, g, "editor");
		// Ann, an Editor of P, makes S and S2 there: she is their Admin; Kim has no row of her own anywhere.
		const ann = await s.n.person("Ann", p);
		const byAnn = { kind: "person", person: ann.person } as const;
		const [session, other] = [
			sessionOf(
				await things.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: p, name: "S", input: {}, by: byAnn },
					context,
				),
			),
			sessionOf(
				await things.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: p, name: "S2", input: {}, by: byAnn },
					context,
				),
			),
		];
		const agent = await s.agentOf(session);
		// Reads, sends, stops and configures S's agent: the route's answer and the agent thing's own admission.
		await asking({ kind: "server" }, session, callerKey(kim), async (answer) =>
			assert.deepEqual(
				answer.value,
				{ agentThing: agent, ticks: ["archive", "configure", "read", "send", "stop"] },
				"Kim's ticks on S's agent through G's Editor row on P",
			),
		);
		// Spawn's methods are the agents' only (a person's Configure gives none of them).
		assert.deepEqual(await s.n.granted(kim, session, agent), [
			"archive",
			"archiveAgent",
			"configure",
			"moveLocation",
			"read",
			"send",
			"setCompaction",
			"setMain",
			"setModel",
			"stop",
		]);
		// Makes, removes and renames in S (and hides there); Share stays with Admins, and so does moving what is in S
		// (a move changes who gets it: Share's check, which an Editor in S lacks even on what she made).
		await onWorkspace(kim, session, async (ref, ctx) => {
			assert.deepEqual(workspaceMethods(ref), [
				"makeThing",
				"moveThing",
				"removeThing",
				"setName",
				"renameThing",
				"hideThing",
			]);
			const { thing } = await ref.makeThing!({ kind: Board.name, name: "Kim's", input: {} }, ctx);
			await ref.renameThing!({ thing, name: "Kim's board" }, ctx);
			await ref.setName!({ name: "S renamed" }, ctx);
			await assert.rejects(
				onWorkspace(kim, other, (to, inner) => to.moveThing!({ thing, from: session }, inner)),
				/no Move/,
			);
			await ref.removeThing!({ thing }, ctx);
		});
		const [line] = s.n.world.rows("workspaces").filter((row) => row.workspace === session);
		assert.equal(line?.name, "S renamed");
		// Her own Viewer row in S lowers her there: she reads only.
		const own: Party = { kind: "person", person };
		await s.n.role(session, session, own, "viewer");
		await asking({ kind: "server" }, session, callerKey(kim), async (answer) =>
			assert.deepEqual(answer.value, { agentThing: agent, ticks: ["read"] }),
		);
		assert.deepEqual(await s.n.granted(kim, session, agent), ["read"]);
		await onWorkspace(kim, session, async (ref) => assert.deepEqual(workspaceMethods(ref), []));
		// S Private, her row there gone: G's Editor row from above stops at S, nothing reaches her.
		await s.n.role(session, session, own, undefined);
		await things.setPrivate({ workspace: session, private: true }, context);
		await asking({ kind: "server" }, session, callerKey(kim), async (answer) => assert.equal(answer.value, null));
		await assert.rejects(s.n.granted(kim, session, agent));
		// An Admin row from above passes Private: everything, Share too.
		await s.n.role(p, p, g, "admin");
		await asking({ kind: "server" }, session, callerKey(kim), async (answer) =>
			assert.deepEqual(answer.value, { agentThing: agent, ticks: ["archive", "configure", "read", "send", "stop"] }),
		);
		await onWorkspace(kim, session, async (ref) => assert.ok(workspaceMethods(ref).includes("setRole")));
	});
});

describe("a make that takes the maker's last Make", () => {
	it("answers with its thing; the next call meets the workspace without Make", async () => {
		// Only `override` kinds: a session offers its Editors this one and the plugin's own Session tools (never Session
		// defaults), one of which is there already.
		const t = await sessionsServer(context, [ONE_FACET]);
		try {
			const session = await t.session("S");
			const kim = await t.n.person("Kim", session);
			await holding(
				t,
				kim,
				session,
				async (ref, ctx) => {
					await ref.makeThing!({ kind: SessionToolsKind.name, name: "Tools", input: { disabled: [] } }, ctx);
					assert.ok(workspaceMethods(ref).includes("makeThing"));
					// Her make commits and takes her Make: the call answers with its thing all the same.
					const { thing } = await ref.makeThing!({ kind: One.name, name: "Kim's", input: {} }, ctx);
					assert.ok(thing);
					await until(
						ref.state,
						(state) => state.kind === "live" && ref.makeThing === undefined,
						within("no Make", ctx),
					);
				},
				context,
			);
		} finally {
			await t.close();
		}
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
