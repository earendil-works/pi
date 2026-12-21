// The team plugin on the server: the team workspace kind (a quiet team starts without things from above), the hub
// (opening with the hub app), the message of the day (one in Pi, made when the kind registers), a document filed by
// server code, the owners-only settings.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Host,
	isChordError,
	type PiRoamPrincipal,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	ids,
	owner,
	person,
	pluginFacet,
	refused,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type World, world } from "../../../../test/things/world.ts";
import { eventually } from "../../../../test/until.ts";
import { Hub, HubApp, MotdKind, Team } from "../contract.ts";
import { fileDocument } from "../filing.ts";
import { opensOnBoard } from "../move-board.ts";
import { teamPlugin } from "../plugin.ts";
import teamServer from "../server.ts";
import { TeamSettings } from "../team-settings.ts";

const BY = { kind: "plugin", plugin: ids.plugin("test") } as const;

let w: World;
let pi: WorkspaceId;
beforeEach(async () => {
	w = await world(context, [
		await pluginFacet(builtInPlugin("markdown-documents"), "server", context),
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
	it("makes a document as the plugin, with its first text", async () => {
		const things = await w.host.get(Things, {}, context);
		const thing = await fileDocument(things, { workspace: pi, name: "Inbox", markdown: "hello" }, context);
		const first = await w.host.root(
			async (ctx) => {
				const read = withTicks(await ctx.get(DocumentKind.contract, { workspace: pi, thing }), "read");
				return await read!.readText({}, ctx);
			},
			context,
			{ principal: await owner(w, context) },
		);
		assert.equal(first.markdown, "hello");
	});
});

describe("the owners' team settings", () => {
	const holds = (principal: PiRoamPrincipal) =>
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

	// Page audit round 2 (recipes B2): the setting was stored and shown, but no make read it.
	it("makes a team asked neither way quiet once the owner set quiet by default", async () => {
		await w.host.root(
			async (ctx) => (await ctx.get(TeamSettings, {})).setQuietByDefault({ quiet: true }, ctx),
			context,
			{ principal: await owner(w, context) },
		);
		const things = await w.host.get(Things, {}, context);
		const args = { workspace: pi, name: "Default", input: {}, by: BY };
		const { workspace } = await makeWorkspace(things, Team, args, context);
		const info = (await w.host.get(Workspace, { workspace }, context)).info.value;
		assert.ok(info.present);
		assert.equal(info.showsThings, false, "quiet, as the owners' setting says");
	});
});

describe("the board line in a move's dialog", () => {
	// Round 1 page audit (recipes): with Rename withdrawn after the offer, the step passed doing nothing.
	it("fails, saying so, when Rename on the team went after the offer", async () => {
		const leo = await person(w, { name: "Leo", in: [pi], role: "editor" }, context);
		const things = await w.host.get(Things, {}, context);
		const args = { workspace: pi, name: "Crew", input: {}, by: BY };
		const { workspace: team } = await makeWorkspace(things, Team, args, context);
		await w.host.root(
			async (ctx) => {
				// The page's host as the dialog hands it over: its holds are the person's (a host is all the option uses).
				const host = {
					get: (Type: never, params: never) => ctx.get(Type, params),
				} as unknown as Host<PiRoamPrincipal>;
				const offer = await opensOnBoard.offer({ workspace: team, kind: Team.name, to: pi, host }, ctx);
				assert.ok(offer !== undefined, "offered to an Editor, who has Rename");
				const party = { kind: "person", person: leo.person } as const;
				const store = await thingsStore(w.host, context);
				await store.setRole({ workspace: team, party, role: "viewer", source: BY, by: BY }, context);
				const held = await ctx.get(Workspace, { workspace: team });
				await eventually(
					() => withTicks(held, "rename") === undefined,
					(gone) => gone,
				);
				await refused(offer.run(ctx), "forbidden", "noRename");
			},
			context,
			{ principal: leo },
		);
	});
});
