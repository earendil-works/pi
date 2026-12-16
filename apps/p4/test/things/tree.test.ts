// The tree's writes (`tree.ts`): Pi, the one root, from the first start; a workspace made by server code (its
// line with its kind, name and path, no thing row; its maker's Admin row there, a person's or an agent's; a session
// kind's own agents' Editor row; a leaf parent refused); a thing made with its one place and its maker's Admin row;
// moved, its place changes and nothing else; removed, it is deleted (its role rows and switches everywhere, then its
// `deleted` hooks); a workspace removed takes what lives there. A fixed thing (target §8) is refused a removal and a
// move (also while its kind's plugin is away), for every caller (server code and over the wire), and goes with its
// workspace.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	type P4Principal,
	type Party,
	type Reference,
	type Source,
	sessionOf,
	type ThingId,
	type ThingOrWorkspaceId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { makeThing, ThingKinds, Things } from "@earendil-works/p4/v1/server";
import { ids, within } from "@earendil-works/p4/v1/testing";
import { ThingsStore, WorkspaceKinds } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import {
	Board,
	FIXED,
	FIXED_FACET,
	Fixture,
	HOOKS,
	LEAF,
	resetFixed,
	Seeded,
	SPACES_PLUGIN,
	TestArea,
	TestLeaf,
	TestRoom,
	TestSession,
} from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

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

/** A workspace named `name` under `parent`, made by `by`. */
function plain(parent: WorkspaceId, name: string, by: Source = BY) {
	return store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by }, context);
}

/** A board named `name` in `workspace`, made by `by`. */
function board(workspace: WorkspaceId, name = "Sketch", by: Source = BY) {
	return store.make({ kind: Board.name, workspace, name, input: {}, by }, context);
}

/** The role rows on disk at `at` (a workspace or a thing): party, role and source parsed. */
function rolesAt(at: ThingOrWorkspaceId) {
	return w
		.rows("roles")
		.filter((row) => row.at === at)
		.map((row) => ({
			party: JSON.parse(String(row.party)) as Party,
			role: String(row.role),
			source: JSON.parse(String(row.source)) as Source,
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

/** Where `thing` lives, on disk. */
const placesOf = (thing: ThingId) =>
	w
		.rows("places")
		.filter((row) => row.thing === thing)
		.map((row) => String(row.workspace));

describe("the tree", () => {
	it("starts with Pi, the one root; a workspace is made under one that exists", async () => {
		const roots = (await store.workspaces.children.page({ parent: NO_PARENT }, 10, context)).items;
		assert.deepEqual(
			roots.map(({ workspace, kind, name }) => [workspace, kind, name]),
			[[pi, "pi.things.pi", "Root"]],
		);
		const team = await plain(pi, "Team");
		const [row] = (await store.workspaces.one.page({ workspace: team }, 1, context)).items;
		assert.deepEqual(row, {
			workspace: team,
			kind: TestArea.name,
			name: "Team",
			opensWith: null,
			parent: pi,
			private: false,
			showsThings: true,
			path: [pi, team],
			pathText: `${pi}/${team}/`,
			archivedAt: ids.epochMs(0),
		});
		await assert.rejects(plain(ids.workspace("nowhere"), "x"), /no workspace nowhere/);
		// After a reload of the plugin Pi is still the one root.
		await w.reload("pi.things", context);
		const again = await w.host.get(ThingsStore, {}, context);
		assert.equal((await again.workspaces.children.page({ parent: NO_PARENT }, 10, context)).items.length, 1);
	});

	it("gives a workspace's maker an Admin row there, a person's or an agent's, none for a plugin; a leaf holds no workspaces", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const team = await plain(pi, "Team", { kind: "person", person: ada });
		assert.deepEqual(rolesAt(team), [
			{ party: { kind: "person", person: ada }, role: "admin", source: { kind: "system", as: "maker" } },
		]);
		const sessionAt = await store.makeWorkspace(
			{ kind: TestLeaf.name, workspace: team, name: "s1", input: {}, by: BY },
			context,
		);
		assert.deepEqual(LEAF.made, [sessionAt]);
		assert.deepEqual(rolesAt(sessionAt), []);
		const inner = await plain(team, "Inner", { kind: "agent", session: ids.session("s1") });
		assert.deepEqual(rolesAt(inner), [
			{
				party: { kind: "agent", session: ids.session("s1") },
				role: "admin",
				source: { kind: "system", as: "maker" },
			},
		]);
		await assert.rejects(plain(sessionAt, "below a leaf"), /holds no workspaces/);
	});

	it("gives a session's own agents an Editor row there in the make's commit", async () => {
		const session = await store.makeWorkspace(
			{ kind: TestSession.name, workspace: pi, name: "s", input: {}, by: BY },
			context,
		);
		assert.deepEqual(rolesAt(session), [
			{
				party: { kind: "agent", session: sessionOf(session) },
				role: "editor",
				source: { kind: "system", as: "own-agents" },
			},
		]);
	});
});

describe("making, moving and removing a thing", () => {
	it("make runs the kind's `making`, then one commit: the thing, its place and its maker's Admin row", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const by: Source = { kind: "person", person: ada };
		const thing = await board(pi, "Sketch", by);
		const [row] = (await store.things.one.page({ thing }, 1, context)).items;
		assert.deepEqual([row?.kind, row?.name, row?.madeBy], [Board.name, "Sketch", by]);
		assert.deepEqual(placesOf(thing), [pi]);
		assert.deepEqual(rolesAt(thing), [{ party: by, role: "admin", source: { kind: "system", as: "maker" } }]);
		assert.deepEqual(HOOKS, [`making ${thing}`]);
	});

	it("makes a fixed thing in Pi through the server helper", async () => {
		const things = await w.host.get(Things, {}, context);
		const made = await makeThing(
			things,
			Board,
			{ workspace: pi, name: "Board", input: {}, by: BY, fixed: true },
			context,
		);
		assert.equal(await refusal(things.remove(made, context)), "invalid fixedStays");
	});

	it("refuses a fixed make outside Pi, with a key, or on behalf of a caller", async () => {
		const things = await w.host.get(Things, {}, context);
		const team = await plain(pi, "Team");
		const args = { kind: Board.name, workspace: pi, name: "Board", input: {}, by: BY };
		const key = "kept";
		await things.make({ ...args, key }, context);
		const refused = /a fixed make requires server code, Pi as its workspace, and no key/;
		await assert.rejects(
			things.make({ ...args, workspace: team, fixed: true }, context),
			refused,
			"fixed outside Pi",
		);
		await assert.rejects(things.make({ ...args, key, fixed: true }, context), refused, "fixed with a key");
		const { person } = await store.machineOwner({}, context);
		const owner = { kind: "person", person } as const;
		await assert.rejects(
			store.make({ ...args, by: owner, caller: owner, fixed: true }, context),
			refused,
			"fixed on behalf of a caller",
		);
	});

	it("moves a thing's one place, its rows and switches staying with it", async () => {
		const team = await plain(pi, "Team");
		const thing = await board(pi);
		const kim = { kind: "person", person: await store.createPerson({ name: "Kim", madeBy: BY }, context) } as const;
		await store.setRole({ workspace: pi, thing, party: kim, role: "viewer", source: BY, by: BY }, context);
		await store.move({ workspace: team, from: pi, thing }, context);
		assert.deepEqual(placesOf(thing), [team]);
		assert.deepEqual(
			rolesAt(thing).map(({ party }) => party),
			[kim],
		);
	});

	it("removing is deleting: the role rows on it and the switches about it everywhere go, then its kind's `deleted`", async () => {
		const team = await plain(pi, "Team");
		const thing = await board(pi);
		const kim = { kind: "person", person: await store.createPerson({ name: "Kim", madeBy: BY }, context) } as const;
		await store.setRole({ workspace: pi, thing, party: kim, role: "viewer", source: BY, by: BY }, context);
		await store.setSwitch({ workspace: team, item: { kind: "thing", thing }, shown: false }, context);
		await store.remove({ workspace: pi, thing }, context);
		assert.deepEqual(placesOf(thing), []);
		assert.equal(w.rows("things").filter((row) => row.thing === thing).length, 0);
		assert.deepEqual(rolesAt(thing), []);
		assert.deepEqual((await store.switches.here.page({ workspace: team }, 10, context)).items, []);
		await eventually(
			() => HOOKS,
			(hooks) => hooks.includes(`deleted ${thing}`),
		);
		await eventually(
			() => w.runs("pi.things.retire"),
			(count) => count === 0,
		);
	});

	it("a workspace removed takes the things living there", async () => {
		const team = await plain(pi, "Team");
		const [above, own] = [await board(pi), await board(team)];
		await store.removeWorkspace({ workspace: team }, context);
		await eventually(
			() => w.rows("things").filter((row) => row.thing === own).length,
			(count) => count === 0,
		);
		assert.deepEqual(placesOf(above), [pi]);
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
		await store.setRole({ workspace: team, party: ada, role: "editor", source: BY, by: BY }, context);
		const room = await store.makeWorkspace(
			{ kind: TestRoom.name, name: "Room", workspace: team, input: {}, by: { kind: "person", person } },
			context,
		);
		const fixture = ids.thing(String(w.rows("things").find((row) => row.kind === Fixture.name)?.thing));
		const principal: P4Principal = { kind: "person", person: person, name: "Ada" };
		return { team, room, fixture, principal, person };
	}

	it("is refused a removal and a move, for server code: it stays where it was", async () => {
		const { team, room, fixture } = await fixedWorld();
		assert.equal(await refusal(store.remove({ workspace: room, thing: fixture }, context)), "invalid fixedStays");
		assert.equal(
			await refusal(store.move({ workspace: team, from: room, thing: fixture }, context)),
			"invalid fixedStays",
		);
		assert.deepEqual(placesOf(fixture), [room]);
		// A plain thing in the room still moves: only the fixed one is refused.
		const plainOne = await board(room);
		await store.move({ workspace: team, from: room, thing: plainOne }, context);
		assert.deepEqual(placesOf(plainOne), [team]);
	});

	it("is refused Delete and Move over the wire, with Move held at both ends", async () => {
		const { team, room, fixture, principal } = await fixedWorld();
		await w.host.root(
			async (ctx) => {
				const inRoom = await ctx.get(Workspace, { workspace: room }, { readyTimeout: 500 });
				const inTeam = await ctx.get(Workspace, { workspace: team }, { readyTimeout: 500 });
				// Ada made the room (its Admin) and is an Editor in Team: Move at both.
				await until(inRoom.state, () => inRoom.removeThing !== undefined, within("Move in the room", ctx));
				await until(inTeam.state, () => inTeam.moveThing !== undefined, within("Move in Team", ctx));
				assert.equal(await refusal(inRoom.removeThing!({ thing: fixture }, ctx)), "invalid fixedStays");
				assert.equal(await refusal(inTeam.moveThing!({ thing: fixture, from: room }, ctx)), "invalid fixedStays");
			},
			context,
			{ principal },
		);
		assert.deepEqual(placesOf(fixture), [room]);
	});

	it("is refused a move also while its kind is not served", async () => {
		const { team } = await fixedWorld();
		// A room whose fixed thing is of the seeded kind, whose plugin then goes.
		FIXED.things = [{ kind: Seeded, name: "Seed", input: {}, fixed: true }];
		const seededRoom = await store.makeWorkspace(
			{ kind: TestRoom.name, name: "Seeded room", workspace: team, input: {}, by: BY },
			context,
		);
		const fixed = ids.thing(String(w.rows("things").find((row) => row.kind === Seeded.name)?.thing));
		await until(store.madePending, (pending) => pending.length === 0, context);
		const kinds = await w.host.registry(ThingKinds, context);
		await w.reload(
			SPACES_PLUGIN,
			context,
			defineFacet(() => {}),
		);
		await until(kinds, (table) => !table.has(Seeded.name), context);
		assert.equal(
			await refusal(store.move({ workspace: team, from: seededRoom, thing: fixed }, context)),
			"invalid fixedStays",
		);
		assert.deepEqual(placesOf(fixed), [seededRoom]);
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
