// The tree's writes (`tree.ts`): Pi, the one root, from the first start; a plain workspace made by server code (its
// line with its kind, name and path, no thing row; its maker put in with every workspace tick that fits them, its
// kind's default ticks at itself; a leaf parent refused); a thing made with its link, the default ticks and the maker's
// rows; a thing goes with its last link (its grants and switches everywhere, then its `deleted` hooks); `linkCount`
// kept in the same commit by a make, a link, an unlink and a workspace's clear; a kind of one workspace is linked once.
// A fixed thing (target §8) is refused a link elsewhere (also while its kind's plugin is away), an unlink and a move,
// for every caller (server code and over the wire), and goes with its workspace.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	type P4Principal,
	type Reference,
	type ThingId,
	type ThingOrWorkspaceId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { ThingKinds, ThingsStore, WorkspaceKinds } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { NO_PARENT } from "../tables.ts";
import { Workspace } from "../workspace.ts";
import {
	BOARD_PLUGIN,
	Board,
	FIXED,
	FIXED_FACET,
	Fixture,
	HOOKS,
	LEAF,
	resetFixed,
	Seeded,
	SPACES_PLUGIN,
	TestCrew,
	TestLeaf,
	TestRoom,
} from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 10, context)).items[0]!.workspace;
	HOOKS.length = 0;
	LEAF.made.length = 0;
});

afterEach(() => w.close(context));

/** A plain workspace named `name` under `parent`, made by `by`. */
function plain(parent: WorkspaceId, name: string, by: Source = BY) {
	return store.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name, input: {}, by },
		context,
	);
}

/** A board named `name` in `workspace`, made by `by`. */
function board(workspace: WorkspaceId, name = "Sketch", by: Source = BY) {
	return store.make({ kind: Board.name, workspace, name, input: {}, by }, context);
}

/** The tick rows on disk of `thing` (in `workspace`, if given): party and source parsed. */
function grantsOf(thing: ThingOrWorkspaceId, workspace?: WorkspaceId) {
	return w
		.rows("ticks")
		.filter((row) => row.thing === thing && (workspace === undefined || row.workspace === workspace))
		.map((row) => ({
			workspace: String(row.workspace),
			party: JSON.parse(String(row.party)) as { kind: string },
			source: JSON.parse(String(row.source)) as Source,
			tick: String(row.tick),
			gives: row.gives === 1,
			version: Number(row.version),
		}));
}

/** The rejection `promise` ends in: its code and message key. */
async function refusal(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
	} catch (error) {
		if (!isChordError(error)) throw error;
		const details = error.details as { readonly message?: { readonly key?: string } } | undefined;
		return `${error.code} ${details?.message?.key ?? ""}`.trim();
	}
	throw new Error("refusal: it was not refused");
}

/** Thing `thing`'s link count as its row has it (`undefined`: no row). */
async function linkCount(thing: ThingId): Promise<number | undefined> {
	return (await store.things.one.page({ thing }, 1, context)).items[0]?.linkCount;
}

describe("the tree", () => {
	it("starts with Pi, the one root; a plain workspace is made under one that exists", async () => {
		const roots = (await store.workspaces.children.page({ parent: NO_PARENT }, 10, context)).items;
		assert.deepEqual(
			roots.map(({ workspace, kind, name }) => [workspace, kind, name]),
			[[pi, "@earendil-works/p4-things.pi", "Pi"]],
		);
		const team = await plain(pi, "Team");
		const [row] = (await store.workspaces.one.page({ workspace: team }, 1, context)).items;
		assert.deepEqual(row, {
			workspace: team,
			kind: ids.kind("@earendil-works/p4-things.plain"),
			name: "Team",
			view: "",
			parent: pi,
			showsThings: true,
			showsPeople: true,
			path: [pi, team],
			pathText: `${pi}/${team}/`,
			archivedAt: ids.epochMs(0),
		});
		await assert.rejects(plain(ids.workspace("nowhere"), "x"), /no workspace nowhere/);
		// After a reload of the plugin Pi is still the one root.
		await w.reload("@earendil-works/p4-things", context);
		const again = await w.host.get(ThingsStore, {}, context);
		assert.equal((await again.workspaces.children.page({ parent: NO_PARENT }, 10, context)).items.length, 1);
	});

	it("puts a workspace's maker in with every workspace tick that fits them; a leaf holds no workspaces", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const team = await plain(pi, "Team", { kind: "person", person: ada });
		const members = w.rows("workspace-members").filter((row) => row.workspace === team);
		assert.deepEqual(
			members.map((row) => JSON.parse(String(row.party))),
			[{ kind: "person", person: ada }],
		);
		assert.deepEqual(
			grantsOf(team, team)
				.map(({ tick }) => tick)
				.sort(),
			["@make:*", "hide", "link", "managePeople", "manageTicks", "rename"],
		);
		// An agent maker gets Link, Hide, Rename and Make (`@make:*`), never the management ticks.
		const sessionAt = await store.makeWorkspace(
			{ kind: TestLeaf.name, workspace: team, name: "s1", input: {}, by: BY },
			context,
		);
		assert.deepEqual(LEAF.made, [sessionAt]);
		const inner = await plain(team, "Inner", { kind: "agent", session: ids.session("s1") });
		assert.deepEqual(
			grantsOf(inner, inner)
				.map(({ tick }) => tick)
				.sort(),
			["@make:*", "hide", "link", "rename"],
		);
		await assert.rejects(plain(sessionAt, "below a leaf"), /holds no workspaces/);
	});
});

describe("making and deleting a thing", () => {
	it("make runs the kind's `making`, then one commit: the thing, its link, the default ticks and the maker's", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const by: Source = { kind: "person", person: ada };
		const thing = await board(pi, "Sketch", by);
		const [row] = (await store.things.one.page({ thing }, 1, context)).items;
		assert.deepEqual([row?.kind, row?.name, row?.madeBy, row?.linkCount], [Board.name, "Sketch", by, 1]);
		assert.deepEqual(
			(await store.links.here.page({ workspace: pi }, 10, context)).items.filter((link) => link.thing === thing),
			[
				{
					workspace: pi,
					thing,
					kind: Board.name,
					name: "Sketch",
					linkCount: 1,
				},
			],
		);
		const grants = grantsOf(thing, pi);
		assert.deepEqual(grants.map(({ party, source, tick }) => `${party.kind} ${source.kind} ${tick}`).sort(), [
			"agents plugin read",
			"everyone plugin read",
			"person person draw",
			"person person look",
			"person person moderate",
			"person person read",
			"person person write",
		]);
		assert.ok(grants.every(({ version, gives }) => version === 1 && gives));
		assert.deepEqual(grants.find(({ party }) => party.kind === "everyone")?.source, {
			kind: "plugin",
			plugin: BOARD_PLUGIN,
		});
		assert.deepEqual(HOOKS, [`making ${thing}`]);
	});

	it("a thing goes with its last link: its grants and switches everywhere, then its kind's `deleted`", async () => {
		const team = await plain(pi, "Team");
		const thing = await board(pi);
		await store.link({ workspace: team, thing }, context);
		assert.equal(await linkCount(thing), 2);
		await store.setSwitch({ workspace: team, item: { kind: "thing", thing }, shown: false }, context);
		await store.unlink({ workspace: pi, thing }, context);
		assert.equal(await linkCount(thing), 1);
		await store.unlink({ workspace: team, thing }, context);
		assert.equal(await linkCount(thing), undefined);
		assert.deepEqual(grantsOf(thing), []);
		assert.deepEqual((await store.switches.here.page({ workspace: team }, 10, context)).items, []);
		await eventually(
			() => HOOKS,
			(hooks) => hooks.includes(`deleted ${thing}`),
		);
		await eventually(
			() => w.runs("@earendil-works/p4-things.retire"),
			(count) => count === 0,
		);
	});
});

describe("`linkCount`", () => {
	/** How many links of `thing` are on disk. */
	const links = (thing: ThingId) => w.rows("links").filter((row) => row.thing === thing).length;

	it("goes down for each thing linked elsewhere when a workspace is removed; one linked only there goes", async () => {
		const team = await plain(pi, "Team");
		const [shared, own] = [await board(pi), await board(team)];
		await store.link({ workspace: team, thing: shared }, context);
		assert.equal(await linkCount(shared), 2);
		await store.removeWorkspace({ workspace: team }, context);
		await eventually(
			() => linkCount(shared),
			(count) => count === 1,
		);
		await eventually(
			() => linkCount(own),
			(count) => count === undefined,
		);
	});

	it("agrees with the links on disk after racing links and unlinks", async () => {
		const spaces = [await plain(pi, "a"), await plain(pi, "b"), await plain(pi, "c")];
		const thing = await board(pi);
		await Promise.all(
			spaces.flatMap((workspace) => [
				store.link({ workspace, thing }, context),
				store.unlink({ workspace, thing }, context),
				store.link({ workspace, thing }, context),
			]),
		);
		assert.equal(await linkCount(thing), links(thing));
	});
});

describe("a fixed thing", () => {
	/** A world with the fixed things' fixtures: Team, and a room in it Ada made with its fixed thing. */
	async function fixedWorld() {
		await w.close(context);
		w = await world(context, [FIXED_FACET]);
		store = await w.host.get(ThingsStore, {}, context);
		await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestRoom.name), context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 10, context)).items[0]!.workspace;
		resetFixed();
		const team = await plain(pi, "Team");
		const person = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const ada: Party = { kind: "person", person };
		await store.putParty({ workspace: team, party: ada, source: BY }, context);
		await store.setTicks(
			{ source: BY, ticks: [{ workspace: team, thing: team, party: ada, tick: "link", gives: true }] },
			context,
		);
		const room = await store.makeWorkspace(
			{ kind: TestRoom.name, name: "Room", workspace: team, input: {}, by: { kind: "person", person } },
			context,
		);
		const fixture = ids.thing(String(w.rows("things").find((row) => row.kind === Fixture.name)?.thing));
		const principal: P4Principal = { kind: "person", person: person, name: "Ada" };
		return { team, room, fixture, principal, person };
	}

	/** Where `thing` is linked, on disk. */
	const linkedIn = (thing: ThingId) =>
		w
			.rows("links")
			.filter((row) => row.thing === thing)
			.map((row) => String(row.workspace));

	it("is refused a link elsewhere, an unlink and a move, for server code: it stays where it was", async () => {
		const { team, room, fixture } = await fixedWorld();
		assert.equal(await refusal(store.link({ workspace: team, thing: fixture }, context)), "invalid fixedHereOnly");
		for (const expect of [undefined, "remove", "delete"] as const) {
			const asked = { workspace: room, thing: fixture, ...(expect === undefined ? {} : { expect }) };
			assert.equal(await refusal(store.unlink(asked, context)), "invalid fixedStays", String(expect));
		}
		assert.equal(
			await refusal(store.move({ workspace: team, from: room, thing: fixture }, context)),
			"invalid fixedStays",
		);
		assert.deepEqual(linkedIn(fixture), [room]);
		// A plain thing in the room still moves, unlinks and links: only the fixed one is refused.
		const plainOne = await board(room);
		await store.link({ workspace: team, thing: plainOne }, context);
		await store.unlink({ workspace: room, thing: plainOne }, context);
		assert.deepEqual(linkedIn(plainOne), [team]);
	});

	it("is refused Remove, Delete, Move and Link here over the wire, with every tick for them held", async () => {
		const { team, room, fixture, principal, person } = await fixedWorld();
		await w.host.root(
			async (ctx) => {
				const inRoom = await ctx.get(Workspace, { workspace: room }, { readyTimeout: 500 });
				const inTeam = await ctx.get(Workspace, { workspace: team }, { readyTimeout: 500 });
				// Ada made the room: Link there; Link in Team too.
				await until(inRoom.state, () => inRoom.unlinkThing !== undefined, within("Link in the room", ctx));
				await until(inTeam.state, () => inTeam.moveThing !== undefined, within("Link in Team", ctx));
				for (const expect of ["remove", "delete"] as const) {
					assert.equal(await refusal(inRoom.unlinkThing!({ thing: fixture, expect }, ctx)), "invalid fixedStays");
				}
				assert.equal(await refusal(inTeam.moveThing!({ thing: fixture, from: room }, ctx)), "invalid fixedStays");
			},
			context,
			{ principal },
		);
		assert.deepEqual(linkedIn(fixture), [room]);
		// Link here of a fixed thing coming down from above (a crew's board, in a workspace below the crew): Ada has Link
		// at both ends and is let in, so only its being fixed refuses it.
		const by: Source = { kind: "person", person };
		const crew = await store.makeWorkspace(
			{ kind: TestCrew.name, name: "Crew", workspace: team, input: {}, by },
			context,
		);
		const below = await store.makeWorkspace(
			{ kind: ids.kind("@earendil-works/p4-things.plain"), name: "Below", workspace: crew, input: {}, by },
			context,
		);
		const board = String(w.rows("links").find((link) => link.workspace === crew)?.thing);
		await w.host.root(
			async (ctx) => {
				const inBelow = await ctx.get(Workspace, { workspace: below }, { readyTimeout: 500 });
				await until(inBelow.state, () => inBelow.linkThing !== undefined, within("Link below", ctx));
				assert.equal(await refusal(inBelow.linkThing!({ thing: ids.thing(board) }, ctx)), "invalid fixedHereOnly");
			},
			context,
			{ principal },
		);
		assert.deepEqual(linkedIn(ids.thing(board)), [crew]);
	});

	it("linking elsewhere gives the fixed refusal even when the kind is not currently served", async () => {
		const { team, room } = await fixedWorld();
		// A room whose fixed thing is of the seeded kind, whose plugin then goes.
		FIXED.things = [{ kind: Seeded, name: "Seed", input: {}, fixed: true }];
		const seededRoom = await store.makeWorkspace(
			{ kind: TestRoom.name, name: "Seeded room", workspace: team, input: {}, by: BY },
			context,
		);
		const fixed = String(w.rows("things").find((row) => row.kind === Seeded.name)?.thing);
		await until(store.madePending, (pending) => pending.length === 0, context);
		const kinds = await w.host.registry(ThingKinds, context);
		await w.reload(
			SPACES_PLUGIN,
			context,
			defineFacet(() => {}),
		);
		await until(kinds, (table) => !table.has(Seeded.name), context);
		for (const to of [team, room]) {
			assert.equal(
				await refusal(store.link({ workspace: to, thing: ids.thing(fixed) }, context)),
				"invalid fixedHereOnly",
			);
		}
		assert.deepEqual(linkedIn(ids.thing(fixed)), [seededRoom]);
	});

	it("goes with its workspace: the room's removal removes it and runs its `deleted`", async () => {
		const { room, fixture } = await fixedWorld();
		await store.removeWorkspace({ workspace: room }, context);
		await eventually(
			() => w.rows("things").filter((row) => row.thing === fixture).length,
			(n) => n === 0,
		);
		await eventually(
			() => FIXED.deleted,
			(deleted) => deleted.includes(fixture) && deleted.includes(room),
		);
	});
});
