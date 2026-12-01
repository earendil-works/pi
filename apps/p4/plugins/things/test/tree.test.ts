// The tree's writes (`tree.ts`): Pi, the one root, from the first start; a plain workspace made by server code (its
// line with its kind, name and path, no thing row; its maker put in with every workspace tick that fits them, its kind's default ticks at
// itself; a leaf parent refused); a thing made with its link, the default ticks and the maker's rows; a thing goes
// with its last link (its grants and switches everywhere, then its `deleted` hooks); `linkCount` kept in the same
// commit by a make, a link, an unlink and a workspace's clear; a kind of one workspace is linked once.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { BOARD_PLUGIN, Board, HOOKS, LEAF, TestLeaf } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 10, context)).items[0]!.workspace;
	HOOKS.length = 0;
	LEAF.made.length = 0;
});

afterEach(() => w.close(context));

/** A plain workspace named `name` under `parent`, made by `by`. */
function plain(parent: string, name: string, by: Source = BY): Promise<string> {
	return store.makeWorkspace({ kind: "things.plain", workspace: parent, name, input: {}, by }, context);
}

/** A board named `name` in `workspace`, made by `by`. */
function board(workspace: string, name = "Sketch", by: Source = BY): Promise<string> {
	return store.make({ kind: Board.name, workspace, name, input: {}, by }, context);
}

/** The tick rows on disk of `thing` (in `workspace`, if given): party and source parsed. */
function grantsOf(thing: string, workspace?: string) {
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

/** Thing `thing`'s link count as its row has it (`undefined`: no row). */
async function linkCount(thing: string): Promise<number | undefined> {
	return (await store.things.one.page({ thing }, 1, context)).items[0]?.linkCount;
}

describe("the tree", () => {
	it("starts with Pi, the one root; a plain workspace is made under one that exists", async () => {
		const roots = (await store.workspaces.children.page({ parent: "" }, 10, context)).items;
		assert.deepEqual(
			roots.map(({ workspace, kind, name }) => [workspace, kind, name]),
			[[pi, "things.pi", "Pi"]],
		);
		const team = await plain(pi, "Team");
		const [row] = (await store.workspaces.one.page({ workspace: team }, 1, context)).items;
		assert.deepEqual(row, {
			workspace: team,
			kind: "things.plain",
			name: "Team",
			view: "",
			parent: pi,
			showsThings: true,
			showsPeople: true,
			path: [pi, team],
			pathText: `${pi}/${team}/`,
			archivedAt: 0,
			archivedBy: null,
		});
		await assert.rejects(plain("nowhere", "x"), /no workspace nowhere/);
		// After a reload of the plugin Pi is still the one root.
		await w.reload("@earendil-works/p4-things", context);
		const again = await w.host.get(ThingsStore, {}, context);
		assert.equal((await again.workspaces.children.page({ parent: "" }, 10, context)).items.length, 1);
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
		const inner = await plain(team, "Inner", { kind: "agent", session: "s1" });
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
			() => w.runs("things.retire"),
			(count) => count === 0,
		);
	});
});

describe("`linkCount`", () => {
	/** How many links of `thing` are on disk. */
	const links = (thing: string) => w.rows("links").filter((row) => row.thing === thing).length;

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
