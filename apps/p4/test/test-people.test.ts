// The people a plugin's test signs in as (`person`, `owner` of `@earendil-works/p4/v1/testing`). `person`: a new
// person, stored as made by hand and signed in through a client as themselves (no owner); put into each workspace its
// `in` names by hand, and into no other; a workspace that doesn't exist rejects. `owner`: the machine's owner, whom an
// owner's object admits.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Contract,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	type RefState,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ControlPlugins } from "@earendil-works/p4/v1/control";
import { Things } from "@earendil-works/p4/v1/server";
import { ids, owner, person, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../src/things/contract.server.ts";
import { partyKey } from "../src/things/contract.ts";
import { Me } from "../src/things/me.ts";
import { Place } from "./plugins/places/contract.ts";
import { within } from "./until.ts";

let t: TestServer;
let pi: WorkspaceId;

beforeEach(async () => {
	t = await testServer({ plugins: ["test/plugins/places"] }, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});

afterEach(() => t.close(context));

/** A workspace in Pi, made as the server. */
function workspaceInPi(name: string): Promise<WorkspaceId> {
	return t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const args = {
			kind: Place.name,
			workspace: pi,
			name,
			input: {},
			by: { kind: "manual" },
		} as const;
		return (await things.makeWorkspace(args, ctx)).workspace;
	}, context);
}

/** Who `principal` is to the server: `Me` held over a client signed in as them, once it answered. */
async function meOf(principal: P4Principal) {
	const client = await t.client(principal, context);
	const me = client.hold(Me, {}, context);
	await until(me.state, (state) => state.kind === "live", within("Me", context));
	return me.me.value;
}

/** Where a hold `ref` settles: live, or denied. */
function settled(ref: Pick<Reference<Contract>, "state">, what: string): Promise<RefState> {
	return until(
		ref.state,
		(state) => state.kind === "live" || (state.kind === "failed" && state.cause.kind === "denied"),
		within(what, context),
	);
}

describe("person", () => {
	it("makes a person, stored as made by hand, whom a client signs in as, no owner", async () => {
		const leo = await person(t, { name: "Leo" }, context);
		assert.equal(leo.name, "Leo");
		const store = await t.host.get(ThingsStore, {}, context);
		const [row] = (await store.persons.one.page({ person: leo.person }, 1, context)).items;
		assert.deepEqual(
			row,
			{ person: leo.person, name: "Leo", owner: false, madeBy: { kind: "manual" } },
			"the person is stored, made by hand",
		);
		assert.deepEqual(await meOf(leo), { kind: "person", person: leo.person, name: "Leo", owner: false });
	});

	it("puts them into each workspace `in` names, and into no other", async () => {
		const team = await workspaceInPi("Team");
		const other = await workspaceInPi("Other");
		const elsewhere = await workspaceInPi("Elsewhere");
		const leo = await person(t, { name: "Leo", in: [ids.workspace(team), ids.workspace(other)] }, context);
		const store = await t.host.get(ThingsStore, {}, context);
		const party = { kind: "person", person: leo.person } as const;
		const rows = await store.roles.ofParty.page({ partyKey: partyKey(party) }, 3, context);
		assert.deepEqual(
			rows.items.map(({ at, role, source }) => ({ at, role, source })).sort((a, b) => (a.at < b.at ? -1 : 1)),
			[team, other]
				.map((at) => ({ at, role: "editor", source: { kind: "manual" } }))
				.sort((a, b) => (a.at < b.at ? -1 : 1)),
			"a person is given Editor in each workspace `in` names, by hand",
		);
		const client = await t.client(leo, context);
		for (const workspace of [team, other]) {
			const state = await settled(
				client.hold(Workspace, { workspace: ids.workspace(workspace) }, context),
				`put into ${workspace}`,
			);
			assert.equal(state.kind, "live", "a person `in` names is let into the workspace");
		}
		const outside = await settled(
			client.hold(Workspace, { workspace: ids.workspace(elsewhere) }, context),
			"not put in",
		);
		assert.equal(outside.kind, "failed", "a person is let into no workspace `in` doesn't name");
	});

	it("rejects a workspace that doesn't exist", async () => {
		await assert.rejects(person(t, { name: "Leo", in: [ids.workspace("no-such-workspace")] }, context), {
			code: "invalid",
			message: /things: no workspace no-such-workspace/,
		});
	});
});

describe("owner", () => {
	it("is the machine's owner, whom an owner's object admits", async () => {
		const machine = await owner(t, context);
		assert.deepEqual(
			await meOf(machine),
			{ kind: "person", person: machine.person, name: machine.name, owner: true },
			"owner answers the machine's owner",
		);
		const client = await t.client(machine, context);
		const state = await settled(client.hold(ControlPlugins, {}, context), "the owner's plugins");
		assert.equal(state.kind, "live", "the owner holds an owner's object");
		const leo = await person(t, { name: "Leo", in: [pi] }, context);
		const refused = await settled((await t.client(leo, context)).hold(ControlPlugins, {}, context), "not the owner");
		assert.equal(refused.kind, "failed", "a person who isn't the owner is refused it");
	});
});
