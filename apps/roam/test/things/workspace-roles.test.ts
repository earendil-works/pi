// The plugin roles a place offers (`Workspace.roles`, `plugin-roles.ts`; page audit round 2, things-b M1): those the
// kinds of the things living there or coming down name in a tick, per audience, each once, given with Share and live (a
// thing made or removed there or above, its kind uninstalled or back); `setRole` adds only such a role (`roleUnknown`
// for a name not offered, one named twice, or one of another kind on a thing's row), a row keeping the ones it holds.
// And a role write changes only what it names (`Workspace.setRole`, `setRoleExtra`, applied on the row as stored): a
// rung keeps the plugin roles its own row there holds and those the party has there from elsewhere that the target
// offers; a plugin role turned on or off keeps the rung and the others; two at once both hold; none for a party with
// no role there (`noRoleThere`); an elevation never written into a row.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	admin,
	type Context,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	NO_THING,
	NO_TIME,
	type Party,
	type PiRoamPrincipal,
	type PluginFacet,
	partyKey,
	plugin,
	type Reference,
	type Source,
	type ThingId,
	until,
	viewer,
	type WithTicks,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { ShareList } from "../../src/things/lists.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { Board, TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const forums = plugin("test");
const label = (key: string) => ({ namespace: "test", key, params: [] });
const Moderator = forums.role("moderator", { label: label("moderator") });
const Helper = forums.role("helper", { label: label("helper") });
const Pinner = forums.role("pinner", { label: label("pinner") });

/** A thread: read at Viewer; lock for Admin or a Moderator (everyone), help for a Helper (agents alone). */
const Thread = forums.thing("thread", {
	version: 1,
	ticks: {
		read: { label: label("read"), atLeast: viewer },
		lock: { label: label("lock"), atLeast: [admin, Moderator], gives: ["read"] },
		help: { label: label("help"), for: "agents", atLeast: [admin, Helper], gives: ["read"] },
	},
});

/** A poll: read at Viewer; pin for Admin or a Pinner (people alone). */
const Poll = forums.thing("poll", {
	version: 1,
	ticks: {
		read: { label: label("read"), atLeast: viewer },
		pin: { label: label("pin"), for: "people", atLeast: [admin, Pinner], gives: ["read"] },
	},
});

/** The thread's and the poll's plugin. */
const THREADS: PluginFacet<PiRoamPrincipal> = {
	name: "roam-test-threads",
	facet: defineFacet((host) => {
		thingServer(host, Thread, { implement: () => ({}) });
		thingServer(host, Poll, { implement: () => ({}) });
	}),
};

/** The thread's plugin uninstalled: a facet contributing nothing. */
const NO_THREADS = defineFacet(() => {});

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A workspace's reference with Share. */
type ShareOf = WithTicks<typeof Workspace, ["share"]>;

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context, [THREADS]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const make = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

/** Asserts `promise` is refused with `roleUnknown` (`why`: what the refusal is). */
async function unknownRole(promise: Promise<unknown>, why: string): Promise<void> {
	await assert.rejects(
		promise,
		(error: unknown) => isChordError(error) && error.code === "invalid" && /isn't offered/.test(error.message),
		why,
	);
}

describe("the roles a place offers", () => {
	it("are its kinds' named roles per audience, live as a thing is made here or above and removed", async () => {
		const team = await make(pi, "Team");
		const owner = await store.machineOwner({}, context);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: team });
				const roles = ref.roles!;
				(await roles.watch(ctx)).start(async () => {});
				const names = () => ({
					people: roles.value.people.map(({ name }) => name),
					agents: roles.value.agents.map(({ name }) => name),
				});
				assert.deepEqual(names(), { people: [], agents: [] }, "a board names no role");
				const thread = await store.make(
					{ kind: Thread.name, workspace: pi, name: "T", input: {}, by: BY },
					context,
				);
				await until(roles, (now) => now.people.length > 0, within("a thread from above", ctx));
				// `lock` is for people and agents alike; `help` for agents alone.
				assert.deepEqual(names(), { people: [Moderator.name], agents: [Helper.name, Moderator.name] });
				await store.make({ kind: Board.name, workspace: team, name: "B", input: {}, by: BY }, context);
				await store.remove({ workspace: pi, thing: thread }, context);
				await until(roles, (now) => now.people.length === 0, within("the thread removed", ctx));
			},
			context,
			{ principal: { kind: "person", person: owner.person, name: "Owner" } },
		);
	});

	it("count a thing hidden here (its switch, a quiet place), for the menu and setRole alike, not one stopped higher up", async () => {
		const team = await make(pi, "Team");
		const quiet = await make(pi, "Quiet");
		const below = await make(team, "Below");
		const owner = await store.machineOwner({}, context);
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		const thread = await store.make({ kind: Thread.name, workspace: pi, name: "T", input: {}, by: BY }, context);
		await store.setSwitch({ workspace: team, item: { kind: "thing", thing: thread }, shown: false }, context);
		await store.setDefaults({ workspace: quiet, showsThings: false }, context);
		const offered = async (workspace: WorkspaceId) =>
			await w.host.root(
				async (ctx) => (await ctx.get(Workspace, { workspace })).roles!.value.people.map(({ name }) => name),
				context,
				{ principal: { kind: "person", person: owner.person, name: "Owner" } },
			);
		assert.deepEqual(await offered(team), [Moderator.name], "the thread switched off at Team");
		assert.deepEqual(await offered(quiet), [Moderator.name], "the thread at a quiet place");
		assert.deepEqual(await offered(below), [], "the thread stopped above Below");
		const put = (workspace: WorkspaceId) =>
			store.setRole(
				{
					workspace,
					party: { kind: "person", person: kim },
					role: "viewer",
					extras: [Moderator.name],
					source: BY,
					by: BY,
				},
				context,
			);
		await put(team);
		await put(quiet);
		await unknownRole(put(below), "a role of a thing stopped above");
	});

	it("follow a kind's uninstall and its return without a thing made or removed", async () => {
		const team = await make(pi, "Team");
		const owner = await store.machineOwner({}, context);
		await store.make({ kind: Thread.name, workspace: team, name: "T", input: {}, by: BY }, context);
		await w.host.root(
			async (ctx) => {
				const roles = (await ctx.get(Workspace, { workspace: team })).roles!;
				(await roles.watch(ctx)).start(async () => {});
				await until(roles, (now) => now.people.length === 1, within("the thread's Moderator", ctx));
				await w.reload(THREADS.name, context, NO_THREADS);
				await until(roles, (now) => now.people.length === 0, within("the thread's kind uninstalled", ctx));
				await w.reload(THREADS.name, context, THREADS.facet);
				await until(roles, (now) => now.people.length === 1, within("the thread's kind back", ctx));
			},
			context,
			{ principal: { kind: "person", person: owner.person, name: "Owner" } },
		);
	});

	it("bound setRole's extras: a role offered here for the party's audience or held by its row, once; a thing's its kind's", async () => {
		const team = await make(pi, "Team");
		const thread = await store.make({ kind: Thread.name, workspace: team, name: "T", input: {}, by: BY }, context);
		const board = await store.make({ kind: Board.name, workspace: team, name: "B", input: {}, by: BY }, context);
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		const party = { kind: "person", person: kim } as const;
		const put = (extras: string[], thing?: typeof board) =>
			store.setRole(
				{
					workspace: team,
					...(thing === undefined ? {} : { thing }),
					party,
					role: "viewer",
					extras,
					source: BY,
					by: BY,
				},
				context,
			);
		await put([Moderator.name]);
		await unknownRole(put(["made-up"]), "a name no kind here offers");
		await unknownRole(put([Moderator.name, Moderator.name]), "a role named twice");
		await unknownRole(put([Helper.name]), "an agents' role on a person's row");
		await put([Moderator.name], thread);
		await unknownRole(put([Moderator.name], board), "a role another kind offers, on a board's row");
		// The thread gone, Kim's row keeps its Moderator through a rung change; nobody else gets one.
		await store.remove({ workspace: team, thing: thread }, context);
		await store.setRole(
			{ workspace: team, party, role: "editor", extras: [Moderator.name], source: BY, by: BY },
			context,
		);
		const leo = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		await unknownRole(
			store.setRole(
				{
					workspace: team,
					party: { kind: "person", person: leo },
					role: "viewer",
					extras: [Moderator.name],
					source: BY,
					by: BY,
				},
				context,
			),
			"a role no kind here offers any more, on a row without it",
		);
	});

	it("are what a share row's `extrasHere` tells apart: the roles its own row on the target adds, none without one", async () => {
		const team = await make(pi, "Team");
		const owner = await store.machineOwner({}, context);
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		await store.make({ kind: Thread.name, workspace: team, name: "T", input: {}, by: BY }, context);
		const board = await store.make({ kind: Board.name, workspace: team, name: "B", input: {}, by: BY }, context);
		await store.setRole(
			{
				workspace: team,
				party: { kind: "person", person: kim },
				role: "viewer",
				extras: [Moderator.name],
				source: BY,
				by: BY,
			},
			context,
		);
		await w.host.root(
			async (ctx) => {
				const kimsRow = async (thing: typeof board) => {
					const list = await ctx.get(ShareList, { workspace: team, thing });
					const ready = await until(list.list, (now) => now !== undefined, within("the Share list", ctx));
					const row = ready.rows.find(({ partyKey }) => partyKey === `person/${kim}`)!;
					return [row.rowHere, row.extras, row.extrasHere];
				};
				assert.deepEqual(
					await kimsRow(NO_THING),
					[true, [Moderator.name], [Moderator.name]],
					"the roles Kim's own Team row adds",
				);
				// On the board Moderator comes down from Team: Kim has it, no row of hers adds it there.
				assert.deepEqual(await kimsRow(board), [false, [Moderator.name], []], "Kim's Moderator on the board");
			},
			context,
			{ principal: { kind: "person", person: owner.person, name: "Owner" } },
		);
	});
});

describe("a role write", () => {
	/** `party`'s own row at `at` as stored: its rung and plugin roles, by name; none without one. */
	const rowAt = async (at: WorkspaceId | ThingId, party: Party) => {
		const rows = (await store.roles.at.page({ at }, 50, context)).items;
		const row = rows.find((each) => partyKey(each.party) === partyKey(party));
		return row === undefined ? undefined : { role: row.role, extras: [...row.extras].sort() };
	};

	/** Runs `fn` with `workspace`'s Share as the machine's owner. */
	const asOwner = async <R>(workspace: WorkspaceId, fn: (share: ShareOf, ctx: Context) => Promise<R>): Promise<R> => {
		const owner = await store.machineOwner({}, context);
		return w.host.root(
			async (ctx) => fn(withTicks(await ctx.get(Workspace, { workspace }), "share")!, ctx),
			context,
			{ principal: { kind: "person", person: owner.person, name: "Owner" } },
		);
	};

	/** Team (a thread and a poll there: Moderator and Pinner offered) and Kim. */
	const teamWithKim = async () => {
		const team = await make(pi, "Team");
		const thread = await store.make({ kind: Thread.name, workspace: team, name: "T", input: {}, by: BY }, context);
		await store.make({ kind: Poll.name, workspace: team, name: "P", input: {}, by: BY }, context);
		const kim: Party = { kind: "person", person: await store.createPerson({ name: "Kim", madeBy: BY }, context) };
		return { team, kim, thread };
	};

	it("keeps the plugin roles the party's own row there holds through a rung change, also one no kind offers now", async () => {
		const { team, kim, thread } = await teamWithKim();
		await store.setRole(
			{ workspace: team, party: kim, role: "viewer", extras: [Moderator.name], source: BY, by: BY },
			context,
		);
		await asOwner(team, (share, ctx) => share.setRole({ party: kim, role: "editor" }, ctx));
		assert.deepEqual(await rowAt(team, kim), { role: "editor", extras: [Moderator.name] }, "Kim's Moderator kept");
		await store.remove({ workspace: team, thing: thread }, context);
		await asOwner(team, (share, ctx) => share.setRole({ party: kim, role: "admin" }, ctx));
		assert.deepEqual(await rowAt(team, kim), { role: "admin", extras: [Moderator.name] }, "kept with its kind gone");
		await asOwner(team, (share, ctx) => share.setRole({ party: kim, role: "none" }, ctx));
		assert.deepEqual(await rowAt(team, kim), { role: "none", extras: [] }, "None takes them with it");
	});

	it("keeps a plugin role the party has from elsewhere only where the target offers it", async () => {
		const { team, kim } = await teamWithKim();
		const below = await make(team, "Below");
		const board = await store.make({ kind: Board.name, workspace: below, name: "B", input: {}, by: BY }, context);
		await store.setRole(
			{ workspace: team, party: kim, role: "viewer", extras: [Moderator.name], source: BY, by: BY },
			context,
		);
		await asOwner(below, (share, ctx) => share.setRole({ party: kim, role: "editor" }, ctx));
		assert.deepEqual(await rowAt(below, kim), { role: "editor", extras: [Moderator.name] }, "the thread offers it");
		await asOwner(below, (share, ctx) => share.setRole({ party: kim, role: "editor", thing: board }, ctx));
		assert.deepEqual(await rowAt(board, kim), { role: "editor", extras: [] }, "a board offers no Moderator");
	});

	it("turns one plugin role on or off, keeping the rung and the others", async () => {
		const { team, kim } = await teamWithKim();
		await store.setRole(
			{ workspace: team, party: kim, role: "editor", extras: [Moderator.name], source: BY, by: BY },
			context,
		);
		await asOwner(team, (share, ctx) => share.setRoleExtra({ party: kim, extra: Pinner.name, on: true }, ctx));
		assert.deepEqual(
			await rowAt(team, kim),
			{ role: "editor", extras: [Moderator.name, Pinner.name].sort() },
			"Pinner on beside Moderator",
		);
		await asOwner(team, (share, ctx) => share.setRoleExtra({ party: kim, extra: Moderator.name, on: false }, ctx));
		assert.deepEqual(await rowAt(team, kim), { role: "editor", extras: [Pinner.name] }, "Moderator off, Pinner kept");
		await unknownRole(
			asOwner(team, (share, ctx) => share.setRoleExtra({ party: kim, extra: Helper.name, on: true }, ctx)),
			"an agents' role on a person's row",
		);
	});

	it("writes a row of its own with the party's role there for a plugin role from a party without one", async () => {
		const { team, kim } = await teamWithKim();
		await store.setRole({ workspace: pi, party: kim, role: "participant", source: BY, by: BY }, context);
		await asOwner(team, (share, ctx) => share.setRoleExtra({ party: kim, extra: Pinner.name, on: true }, ctx));
		assert.deepEqual(await rowAt(team, kim), { role: "participant", extras: [Pinner.name] });
	});

	it("refuses an unknown plugin role turned off as on, and writes nothing to take off one the party lacks", async () => {
		const { team, kim } = await teamWithKim();
		const below = await make(team, "Below");
		await store.setRole({ workspace: team, party: kim, role: "admin", source: BY, by: BY }, context);
		await unknownRole(
			asOwner(below, (share, ctx) => share.setRoleExtra({ party: kim, extra: "test.misspelling", on: false }, ctx)),
			"an unknown role turned off",
		);
		await asOwner(below, (share, ctx) => share.setRoleExtra({ party: kim, extra: Pinner.name, on: false }, ctx));
		assert.equal(await rowAt(below, kim), undefined, "no row of Kim's own at Below: her Admin stays Team's");
	});

	it("refuses a plugin role for a party with no role there, writing nothing", async () => {
		const { team, kim } = await teamWithKim();
		await refused(
			asOwner(team, (share, ctx) => share.setRoleExtra({ party: kim, extra: Pinner.name, on: true }, ctx)),
			"invalid",
			"noRoleThere",
		);
		assert.equal(await rowAt(team, kim), undefined);
	});

	// Astra, ERNDL-1551 step 4: a plugin role's write copied the elevated Admin into a role row, kept after Take back.
	it("never writes an elevation's Admin into a row: a plugin role keeps the rows' rung, none under it refused", async () => {
		const { team, kim } = await teamWithKim();
		await store.elevate({ workspace: team, party: kim, until: NO_TIME, by: BY }, context);
		await refused(
			asOwner(team, (share, ctx) => share.setRoleExtra({ party: kim, extra: Pinner.name, on: true }, ctx)),
			"invalid",
			"noRoleThere",
		);
		await store.setRole({ workspace: pi, party: kim, role: "editor", source: BY, by: BY }, context);
		await asOwner(team, (share, ctx) => share.setRoleExtra({ party: kim, extra: Pinner.name, on: true }, ctx));
		assert.deepEqual(await rowAt(team, kim), { role: "editor", extras: [Pinner.name] }, "the inherited Editor kept");
		await store.takeBack({ workspace: team, party: kim }, context);
		assert.deepEqual(await rowAt(team, kim), { role: "editor", extras: [Pinner.name] }, "Editor once it goes");
	});

	it("keeps both of two writes sent at once: a rung and a plugin role, two plugin roles", async () => {
		const { team, kim } = await teamWithKim();
		await store.setRole({ workspace: team, party: kim, role: "viewer", source: BY, by: BY }, context);
		await asOwner(team, (share, ctx) =>
			Promise.all([
				share.setRole({ party: kim, role: "editor" }, ctx),
				share.setRoleExtra({ party: kim, extra: Moderator.name, on: true }, ctx),
				share.setRoleExtra({ party: kim, extra: Pinner.name, on: true }, ctx),
			]),
		);
		assert.deepEqual(
			await rowAt(team, kim),
			{ role: "editor", extras: [Moderator.name, Pinner.name].sort() },
			"the rung and both plugin roles",
		);
	});
});
