// The team plugin on the server: the team workspace kind (a quiet team starts without things from above), the hub
// (opening with the hub app), the message of the day (one in Pi, made when the kind registers), a notebook filed by
// server code, the owners-only settings.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type P4Principal,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { makeWorkspace, OneThing, Things } from "@earendil-works/p4/v1/server";
import { ids, owner, person } from "@earendil-works/p4/v1/testing";
import notesServer from "../../../../plugins/notes/server.ts";
import { type World, world } from "../../../../test/things/world.ts";
import { within } from "../../../../test/until.ts";
import { Hub, HubApp, MotdKind, Team } from "../contract.ts";
import { fileNotebook } from "../filing.ts";
import { teamPlugin } from "../plugin.ts";
import teamServer from "../server.ts";
import { TeamSettings } from "../team-settings.ts";

const BY = { kind: "plugin", plugin: ids.plugin("test") } as const;

let w: World;
let pi: WorkspaceId;
beforeEach(async () => {
	w = await world(context, [
		{ name: "pi.notes", facet: notesServer },
		{ name: teamPlugin.name, facet: teamServer },
	]);
	pi = await (await w.host.get(Things, {}, context)).pi({}, context);
});
afterEach(() => w.close(context));

describe("the team workspace kind", () => {
	it("starts a quiet team without things from above, in its make's commit", async () => {
		const things = await w.host.get(Things, {}, context);
		const args = { workspace: pi, name: "Quiet", input: { quiet: true }, by: BY };
		const { workspace } = await makeWorkspace(things, Team, args, context);
		const info = (await w.host.get(Workspace, { workspace }, context)).info.value;
		assert.ok(info.present);
		assert.equal(info.showsThings, false);
		assert.equal(info.kind, Team.name);
	});
});

describe("the hub", () => {
	it("is made once its plugin serves it with workspaceServer, opening with the hub app", async () => {
		const things = await w.host.get(Things, {}, context);
		const { workspace } = await makeWorkspace(
			things,
			Hub,
			{ workspace: pi, name: "Hub", input: {}, by: BY },
			context,
		);
		const { info } = await w.host.get(Workspace, { workspace }, context);
		assert.equal(info.value.kind, Hub.name);
		assert.deepEqual(info.value.opensWith, { kind: "app", app: HubApp });
	});
});

describe("the message of the day", () => {
	it("is made in Pi when its kind registers", async () => {
		const one = await w.host.get(OneThing, { kind: MotdKind.name }, context);
		await until(one.thing, (thing) => thing !== "", within("the one thing", context));
	});
});

describe("filing from server code", () => {
	it("makes a notebook as the plugin, with its first note", async () => {
		const things = await w.host.get(Things, {}, context);
		const thing = await fileNotebook(things, { workspace: pi, name: "Inbox", text: "hello" }, context);
		const first = await w.host.root(
			async (ctx) => {
				const read = withTicks(await ctx.get(NotesKind.contract, { workspace: pi, thing }), "read");
				return (await read!.page({}, ctx)).rows[0]?.text;
			},
			context,
			{ principal: await owner(w, context) },
		);
		assert.equal(first, "hello");
	});
});

describe("the owners' team settings", () => {
	const holds = (principal: P4Principal) =>
		w.host.root(
			async (ctx) => {
				try {
					return (await ctx.get(TeamSettings, {})).quietByDefault.value === false;
				} catch (error) {
					if (isChordError(error) && error.code === "forbidden") return false;
					throw error;
				}
			},
			context,
			{ principal },
		);

	it("admits the owner and refuses anyone else", async () => {
		assert.equal(await holds(await owner(w, context)), true);
		assert.equal(await holds(await person(w, { name: "Leo" }, context)), false);
	});
});
