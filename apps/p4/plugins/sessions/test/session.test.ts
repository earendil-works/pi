// The session workspace kind (target §9; ERNDL-1250 test 10, its parts not resting on the machine rule): a session made
// through `makeWorkspace` comes with its agent thing, fixed, in its own commit, with what `making` resolved as A's
// input, and lists it marked fixed; a field the form left out comes from the nearest session defaults (read as the
// server), an explicit `null` stays; a private session hides people from above and its agent thing has no Everyone's
// Read and Send; the defaults kind's ticks (Read, Use for the agents, Edit including Read) and its one thing in Pi.
// R41's rows and `requires` come with the machine rule (ERNDL-1261).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, ThingsList, ticksOf, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { within } from "../../../test/until.ts";
import { type SessionDefaults, SessionDefaultsKind } from "../contract.ts";
import { DefaultsStore } from "../defaults.ts";
import { type SessionsServer, sessionsServer } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context);
});

afterEach(() => s.close());

const MODEL = { provider: "p1", model: "m1", thinking: "medium" } as const;

/** Sets Pi's one "Defaults" thing to `defaults`. */
async function piDefaults(defaults: SessionDefaults): Promise<void> {
	const one = await s.n.host.get(OneThing, { kind: SessionDefaultsKind.name }, context);
	const thing = await until(one.thing, (id) => id !== "", within("Pi's defaults", context));
	await (await s.n.host.get(DefaultsStore, {}, context)).set({ thing, defaults }, context);
}

/** Session `session`'s agent thing's row. */
async function rowOf(session: string) {
	return (await s.store.agents.ofSession.page({ session }, 1, context)).items[0];
}

describe("making a session", () => {
	it("makes its agent thing, fixed and linked in it only, in the session's own commit", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const [thing] = s.n.world.rows("things").filter((row) => row.thing === agent);
		assert.deepEqual([thing?.kind, thing?.fixed, thing?.linkCount], ["sessions.agent", 1, 1]);
		const links = s.n.world.rows("links").filter((row) => row.thing === agent);
		assert.deepEqual(
			links.map((row) => row.workspace),
			[session],
		);
	});

	it("lists its agent thing in the session's things list marked fixed", async () => {
		const ann = await s.n.person("Ann");
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const rows = await s.n.host.root(
			async (ctx) => {
				const list = await ctx.get(ThingsList, { view: "screen", workspace: session, of: "", from: "here" });
				return (await until(list.list, (value) => value !== undefined, within("the first page", ctx))).rows;
			},
			context,
			{ principal: ann },
		);
		assert.deepEqual(
			rows.map(({ thing, fixed }) => [thing, fixed]),
			[[agent, true]],
		);
	});

	it("takes what the form left out from the nearest defaults; an explicit null stays", async () => {
		await piDefaults({ model: MODEL, location: null, shared: true, opensWith: null });
		const inherited = await s.session("Inherited");
		assert.deepEqual((await rowOf(inherited))?.model, MODEL);
		const none = await s.session("None", { model: null });
		assert.equal((await rowOf(none))?.model, null);
	});

	it("makes a private session: people from above hidden, its agent thing without Everyone's Read and Send", async () => {
		await piDefaults({ model: null, location: null, shared: false, opensWith: null });
		const ann = await s.n.person("Ann");
		const secret = await s.session("Secret");
		const [line] = s.n.world.rows("workspaces").filter((row) => row.workspace === secret);
		assert.equal(line?.showsPeople, 0);
		await assert.rejects(s.n.granted(ann, secret, await s.agentOf(secret)));
		const shared = await s.session("Shared", { shared: true });
		assert.deepEqual(await s.n.granted(ann, shared, await s.agentOf(shared)), ["read", "send"]);
	});
});

describe("the defaults kind", () => {
	it("has Read, Use for the agents and Edit including Read, and its one thing in Pi", async () => {
		const ticks = Object.fromEntries(
			ticksOf(SessionDefaultsKind.contract).map(({ name, gives }) => [name, [...gives].sort()]),
		);
		assert.deepEqual(ticks, { read: ["defaults"], use: ["defaults"], edit: ["read", "set"] });
		const one = await s.n.host.get(OneThing, { kind: SessionDefaultsKind.name }, context);
		const thing = await until(one.thing, (id) => id !== "", within("Pi's defaults", context));
		const links = s.n.world.rows("links").filter((row) => row.thing === thing);
		assert.deepEqual(
			links.map((row) => row.workspace),
			[s.n.pi],
		);
	});
});
