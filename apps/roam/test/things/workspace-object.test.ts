// The `Workspace` object (`workspace-object.ts`, target §8, §11, §14): everyone present (a rung there, target §11's who
// wins) is let in and sees `info` (its name, workspace kind, parent's id, Opens with, Private, its default for things
// from above), `makes`, `children` (the level whole and live, followed only while watched; Pi's for `""`) and
// `activity` (its row's facts, live, apart from `info`); one on a path to where they are present is held inert (the
// inert `info`, its Opens with included, children toward their presence, no `makes`, no `activity`, no method), denied
// in the commit that takes that path away; anyone else is denied as for a missing workspace. Its ticks follow the
// caller's rung, from rows here or above, live: Move (Editor: `removeThing`, `moveThing`, the workspaces right below),
// Rename (Editor: `setName`, `setOpensWith` on itself, `renameThing`/`setView` on things living here), Hide (people at
// Editor, agents at Admin: `hideThing`, `setShowsThings`), Share (Admin: `setRole`, `unsetRole`, `setPrivate`,
// `invite`, `revokeInvite`, `makeGroup`). `removeThing` deletes a thing living here; `hideThing` hides only what comes
// from above and never an override thing (showing one is allowed); `moveThing` is one commit checked at both ends (Move
// here and at `from`, let in at `from`, not hidden on the way down, not fixed, one override thing per place); the
// people calls refuse a party the pickers don't offer, the owner's row at Pi and a workspace-managed group outside its
// subtree, need Admin on a thing they name, and a row for a session's agents outside it makes that session Private;
// `archiveWorkspace` (Move here) archives a workspace right below or restores one through the nearest live workspace
// above, races and repeats included, waits for a make's `made`, and makes it and what is below unreadable until
// restored (holders denied, let in again); `Things.archivedOf` by key; `makes` is computed again only when its basis
// (the caller's rung, the override things here, the catalog) changed, and a member's registration asks the views only
// when it changes what they read. A kind asking a rung at the place (`placeAtLeast`) refuses an Editor its Disable
// here, Enable here, move and removal (Admin's), naming the rung, and the lists' rows and `PlaceNeeds` say so before
// any write (`places`, the rung lacking); every other kind is the place's ticks' alone. A kind may ask Admin
// of agents only (people at Editor, as Move does). A quiet place hides each from above, whatever its kind asks.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type ChildRow,
	type Ctx,
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	type KindName,
	ManagedThingsList,
	mayMake,
	NO_KIND,
	obj,
	type Party,
	type PersonId,
	type PiRoamPrincipal,
	PlaceNeeds,
	plugin,
	type Reference,
	type Role,
	type Source,
	sessionOf,
	type ThingId,
	ThingsList,
	ticksOf,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, Gives, Things, thingServer, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { KindHooks, ThingsStore } from "../../src/things/contract.server.ts";
import { partyKey } from "../../src/things/contract.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TreeWrites } from "../../src/things/tree.ts";
import type { WorkspaceInfo } from "../../src/things/workspace.ts";
import type { World as TheWorld } from "../../src/things/world.ts";
import { collected, eventually } from "../until.ts";
import {
	BOARD,
	BOARD_PATH,
	Board,
	Defaults,
	Guard,
	Guide,
	HOOKS,
	Login,
	MADE,
	Seeded,
	SPACES_PLUGIN,
	spacesFacet,
	spacesFacetOf,
	TestArea,
	TestLeaf,
	TestSession,
} from "./kinds.ts";
import { type World, world, worldWithEngine } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let engine: TheWorld;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	({ w, engine } = await worldWithEngine(context));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A workspace kind a plugin of its own registers: nothing else (no thing kind). */
const Extra = testNames.workspace("extra", { leaf: false, make: { atLeast: "editor" }, input: obj({}) });

/**
 * The plugin that installs `Extra` (or, `installed: false`, nothing: as after its removal); `withMaking` gives `Extra`
 * a `making` hook (a new registration whose data, what the make catalog reads, stays the same).
 */
const EXTRA_PLUGIN = ids.plugin("roam-test-extra");

/** `Extra`'s plugin's server facet. */
const extraFacetOf = (installed: boolean, withMaking = false) =>
	defineFacet((host) => {
		if (!installed) return;
		workspaceServer(host, Extra, withMaking ? { making: async () => {} } : {});
	});

/** A workspace under `parent`. */
const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

/** A board living in `workspace` (made by server code: no maker row). */
const board = (workspace: WorkspaceId, name: string, kind = Board.name) =>
	store.make({ kind, name, workspace, input: {}, by: BY }, context);

/** Gives `party` role `given` at `workspace`, or on `thing` there (server code). */
const role = (workspace: WorkspaceId, party: Party, given: Role, thing?: ThingId) =>
	store.setRole(
		{ workspace, ...(thing === undefined ? {} : { thing }), party, role: given, source: BY, by: BY },
		context,
	);

/** A person with role `given` (Editor by default) in `workspace`; their principal and party. */
async function person(
	name: string,
	workspace: WorkspaceId,
	given: Role = "editor",
): Promise<{ principal: PiRoamPrincipal; party: Party; person: PersonId }> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	await role(workspace, party, given);
	return { principal: { kind: "person", person: id, name }, party, person: id };
}

/** The machine's owner as a principal: Admin at Pi by their locked row. */
async function owner() {
	return { kind: "person", person: (await store.machineOwner({}, context)).person, name: "Ann" } as const;
}

/** Runs `fn` as `principal` holding `workspace`'s `Workspace`. */
function holding<T>(
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	fn: (ref: Reference<typeof Workspace>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return w.host.root(async (ctx) => fn(await ctx.get(Workspace, { workspace }, { readyTimeout: 500 }), ctx), context, {
		principal,
	});
}

/** A present holder's info (its defaults and app): an inert one fails the test. */
function shown(info: WorkspaceInfo): Extract<WorkspaceInfo, { readonly present: true }> {
	assert.ok(info.present, "a present holder's info");
	return info;
}

describe("who is let in", () => {
	it("lets in everyone present, a Viewer with `present` only, showing `info`; its parent an id", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team, "viewer");
		const leo = await person("Leo", pi);
		await holding(ada.principal, team, async (ref) => {
			// `present` and the members it gives, `makes` and `activity`: a Viewer has no workspace tick and may make
			// nothing here.
			assert.deepEqual([...ref.granted].sort(), ["activity", "makes", "present"]);
			// Ada is present in Team only: Pi, above her (inert for her), named by its id.
			assert.deepEqual(shown(ref.info.value), {
				present: true,
				workspace: team,
				name: "Team",
				kind: TestArea.name,
				parent: pi,
				opensWith: null,
				private: false,
				showsThings: true,
			});
			assert.equal(ref.moveThing, undefined);
		});
		await holding(leo.principal, team, async (ref) => {
			assert.deepEqual(ref.info.value.parent, pi);
		});
		await holding(leo.principal, pi, async (ref) => assert.equal(ref.info.value.parent, null));
		const dana = {
			kind: "person",
			person: await store.createPerson({ name: "Dana", madeBy: BY }, context),
			name: "Dana",
		} as const;
		await refused(
			holding(dana, team, async () => null),
			"forbidden",
			"notGiven",
		);
	});

	it("grants each workspace tick's methods by the caller's rung, live on the same hold", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team, "viewer");
		await holding(ada.principal, team, async (ref, ctx) => {
			await role(team, ada.party, "editor");
			await until(ref.state, () => ref.setView !== undefined, within("Editor", ctx));
			assert.deepEqual(
				[ref.moveThing, ref.removeThing, ref.hideThing, ref.setShowsThings, ref.renameThing, ref.setName].every(
					(m) => m !== undefined,
				),
				true,
			);
			assert.equal(ref.setRole, undefined, "Share is Admin's");
			await role(team, ada.party, "admin");
			await until(ref.state, () => ref.setRole !== undefined, within("Admin", ctx));
			assert.ok(ref.invite !== undefined && ref.makeGroup !== undefined && ref.setPrivate !== undefined);
			await role(team, ada.party, "participant");
			await until(ref.state, () => ref.hideThing === undefined, within("Participant", ctx));
			assert.deepEqual([ref.moveThing, ref.setRole, ref.setName], [undefined, undefined, undefined]);
		});
	});

	it("gives a role's ticks below where its row is too, but not past a Private place (an Admin row passes)", async () => {
		const team = await plain(pi, "Team");
		const sub = await plain(team, "Sub");
		const ada = await person("Ada", team);
		await holding(ada.principal, sub, async (ref, ctx) => {
			await until(ref.state, () => ref.moveThing !== undefined, within("Sub", ctx));
			assert.equal(ref.info.value.name, "Sub");
		});
		await store.setPrivate({ workspace: sub, private: true }, context);
		await refused(
			holding(ada.principal, sub, async () => null),
			"forbidden",
			"notGiven",
		);
		await role(team, ada.party, "admin");
		await holding(ada.principal, sub, async (ref) => assert.ok(ref.setRole !== undefined));
	});

	it("gives an agent at Editor no Hide, at Admin Hide (hide is people's Editor, agents' Admin)", async () => {
		const team = await plain(pi, "Team");
		const session = await store.makeWorkspace(
			{ kind: TestSession.name, name: "S", workspace: team, input: {}, by: BY },
			context,
		);
		const agent = { kind: "worker", session: sessionOf(session) } as const;
		const party: Party = { kind: "agent", session: sessionOf(session) };
		await role(session, party, "editor");
		await holding(agent, session, async (ref, ctx) => {
			await until(ref.state, () => ref.moveThing !== undefined, within("Editor", ctx));
			assert.deepEqual([ref.hideThing, ref.setShowsThings], [undefined, undefined]);
			await role(session, party, "admin");
			await until(ref.state, () => ref.hideThing !== undefined, within("Admin", ctx));
		});
	});
});

describe("a workspace's own answer", () => {
	it("counts only the rows at the workspace and above, never a row on a thing living there", async () => {
		// A kind with a tick named as a workspace tick: a row on a thing in Team is the thing's, not Team's.
		const Renamer = testNames.thing("renamer", {
			version: 1,
			make: { atLeast: "editor" },
			ticks: { rename: { label: { namespace: "test", key: "rename", params: [] }, atLeast: "admin" } },
		});
		await w.close(context);
		w = await world(context, [
			{ name: "test-renamer", facet: defineFacet((host) => thingServer(host, Renamer, { implement: () => ({}) })) },
		]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team, "viewer");
		const callerKey = callerKeyOf({ kind: "person", person: ada.person });
		const own = async () => (await store.answerOf({ workspace: team, thing: team, callerKey }, context))!.ticks;
		const before = await own();
		const named = await board(team, "n", Renamer.name);
		await role(team, ada.party, "admin", named);
		assert.deepEqual((await store.answerOf({ workspace: team, thing: named, callerKey }, context))?.ticks, [
			"rename",
		]);
		assert.deepEqual(await own(), before);
		assert.ok(!before.includes("rename"));
	});
});

describe("removing, hiding, renaming", () => {
	it("removes a thing living here (deleting it), and a workspace right below by `removeWorkspace`", async () => {
		const team = await plain(pi, "Team");
		const club = await plain(pi, "Club");
		const ada = await person("Ada", pi);
		const thing = await board(pi, "Plan");
		const elsewhere = await board(club, "Elsewhere");
		await holding(ada.principal, pi, async (ref, ctx) => {
			await ref.removeThing!({ thing }, ctx);
			assert.deepEqual((await store.things.one.page({ thing }, 1, context)).items, []);
			// A thing's id where a workspace's belongs: refused at run time.
			await refused(ref.removeWorkspace!({ workspace: ids.workspace(thing) }, ctx), "invalid", "notWorkspaceBelow");
			await ref.removeWorkspace!({ workspace: team }, ctx);
			// Only a thing living here: one from a sibling or none, the same refusal.
			for (const other of [elsewhere, ids.thing("nowhere")]) {
				await refused(ref.removeThing!({ thing: other }, ctx), "invalid", "notHere");
			}
		});
		await eventually(
			async () => (await store.workspaces.one.page({ workspace: team }, 1, context)).items.length,
			(count) => count === 0,
		);
	});

	it("hides only what comes from above; renames and sets the view of a thing living here; renames itself", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const plan = await board(pi, "Plan");
		const own = await board(team, "Own");
		await holding(ada.principal, team, async (ref, ctx) => {
			await ref.hideThing!({ thing: plan, shown: false }, ctx);
			await refused(ref.hideThing!({ thing: own, shown: false }, ctx), "invalid", "fromAboveOnly");
			await ref.setShowsThings!({ shown: false }, ctx);
			await ref.renameThing!({ thing: own, name: "Mine" }, ctx);
			await ref.setView!({ thing: own, view: ids.view("test.board.full") }, ctx);
			await refused(ref.renameThing!({ thing: plan, name: "x" }, ctx), "invalid", "notHere");
			await refused(ref.setView!({ thing: plan, view: ids.view("") }, ctx), "invalid", "notHere");
			await ref.setName!({ name: "Team B" }, ctx);
			await until(ref.info, (info) => info.name === "Team B", within("the new name", ctx));
		});
		const names = Object.fromEntries(w.rows("things").map((row) => [String(row.thing), [row.name, row.view]]));
		assert.deepEqual(names[own], ["Mine", "test.board.full"]);
		const [line] = (await store.workspaces.one.page({ workspace: team }, 1, context)).items;
		assert.deepEqual([line?.name, line?.showsThings], ["Team B", false]);
	});

	// Hiding (things-decisions 235, superseding 228's refusal): an override thing from above may be hidden (its kind from
	// above then applies nowhere here and below), and shown again; in a quiet place one may be shown (the nearest shown
	// applies).
	it("hides an override thing from above and shows it again", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const defaults = await board(pi, "Pi's Defaults", Defaults.name);
		await holding(ada.principal, team, async (ref, ctx) => {
			await ref.hideThing!({ thing: defaults, shown: false }, ctx);
			await ref.hideThing!({ thing: defaults, shown: true }, ctx);
			await ref.setShowsThings!({ shown: false }, ctx);
			await ref.hideThing!({ thing: defaults, shown: true }, ctx);
		});
		assert.deepEqual(
			w.rows("switches").map((row) => [row.workspace === team, row.shown]),
			[[true, 1]],
		);
	});

	it("Opens with: set on the workspace itself, a view or an app, reaches present and inert holders' `info`", async () => {
		const team = await plain(pi, "Team");
		const inner = await plain(team, "Inner");
		const ada = await person("Ada", team);
		const kim = await person("Kim", inner);
		const opensWith = (info: WorkspaceInfo) => JSON.stringify(info.opensWith);
		await holding(kim.principal, team, async (inert, outer) => {
			assert.equal(inert.info.value.present, false);
			await holding(ada.principal, team, async (held, ctx) => {
				assert.equal(shown(held.info.value).opensWith, null, "none at first");
				await held.setOpensWith!({ opensWith: { kind: "app", app: ids.view("test.app") } }, ctx);
				const app = JSON.stringify({ kind: "app", app: "test.app" });
				await until(held.info, (info) => opensWith(info) === app, within("the app", ctx));
				await until(inert.info, (info) => opensWith(info) === app, within("the app, inert", outer));
				await held.setOpensWith!({ opensWith: { kind: "view", view: ids.view("test.area.full") } }, ctx);
				const view = JSON.stringify({ kind: "view", view: "test.area.full" });
				await until(held.info, (info) => opensWith(info) === view, within("the view", ctx));
				await held.setOpensWith!({ opensWith: null }, ctx);
				await until(held.info, (info) => info.opensWith === null, within("cleared", ctx));
			});
		});
	});

	// Astra, round 9: the same refusal for an id of no workspace, so the two can't be told apart.
	it("refuses renaming or setting Opens with of an archived workspace and of none alike, from server code", async () => {
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const caller = { kind: "person", person: (await owner()).person } as const;
		await store.setArchived({ parent: team, workspace: kids, archived: true }, context);
		const refusals = [];
		for (const workspace of [kids, ids.workspace("absent")]) {
			for (const write of [
				() => store.renameWorkspace({ workspace, name: "x", caller }, context),
				() => store.setOpensWith({ workspace, opensWith: null, caller }, context),
			]) {
				refusals.push(
					await write().then(
						() => "written",
						(error: { readonly code?: string; readonly message?: string }) => error.code,
					),
				);
			}
		}
		assert.equal(new Set(refusals).size, 1, String(refusals));
		assert.notEqual(refusals[0], "written");
		assert.deepEqual(
			w
				.rows("workspaces")
				.filter((row) => row.workspace === kids)
				.map((row) => row.name),
			["Kids"],
		);
	});
});

/** Asserts that `write` is refused for want of Admin there, saying so (`what` names it when it isn't). */
const needsAdmin = (write: Promise<unknown>, what: string) =>
	assert.rejects(
		write,
		(error: unknown) =>
			isChordError(error, "forbidden") &&
			(error.details as { message?: { key?: string } } | undefined)?.message?.key === "needsAdmin",
		what,
	);

describe("a kind asking Admin of agents alone at the place (`placeAtLeast`)", () => {
	/** A session in `parent`, its agents Editor of it; their principal and party. */
	async function session(parent: WorkspaceId) {
		const at = await store.makeWorkspace(
			{ kind: TestSession.name, workspace: parent, name: "Deploy fix", input: {}, by: BY },
			context,
		);
		const own = sessionOf(at);
		const party: Party = { kind: "agent", session: own };
		await role(at, party, "editor");
		return { at, party, agent: { kind: "worker", session: own } as const };
	}

	/** What `principal` is given at `at` now, by thing. */
	const givenAt = (principal: PiRoamPrincipal, at: WorkspaceId) =>
		w.host.root(
			async (ctx) => (await ctx.get(Gives, { workspace: at, callerKey: callerKey(principal) })).answers.value,
			context,
		);

	/** Whether `thing` is still there. */
	const stands = async (thing: ThingId) => (await store.things.one.page({ thing }, 1, context)).items.length === 1;

	it("an Editor agent removes what asks nothing (a board), not what asks Admin of agents; an Admin removes each", async () => {
		const { at, party, agent } = await session(pi);
		const plan = await board(at, "Plan");
		const others = [
			["agents at Admin, one per place", await board(at, "Defaults", Defaults.name)],
			["agents at Admin", await board(at, "Guide", Guide.name)],
			["people only", await board(at, "Login", Login.name)],
		] as const;
		await holding(agent, at, async (ref, ctx) => {
			await ref.removeThing!({ thing: plan }, ctx);
			for (const [made, thing] of others)
				await needsAdmin(ref.removeThing!({ thing }, ctx), `an Editor agent's removal refused: made by ${made}`);
		});
		assert.equal(await stands(plan), false);
		for (const [, thing] of others) assert.equal(await stands(thing), true);
		await role(at, party, "admin");
		await holding(agent, at, async (ref, ctx) => {
			for (const [, thing] of others) await ref.removeThing!({ thing }, ctx);
		});
		for (const [, thing] of others) assert.equal(await stands(thing), false);
	});

	it("a move asks it at both ends: out of a place, and into one", async () => {
		const { at, party, agent } = await session(pi);
		const team = await plain(pi, "Team");
		await role(team, party, "editor");
		await role(at, party, "admin");
		const plan = await board(at, "Plan");
		const guide = await board(at, "Guide", Guide.name);
		// Admin where it lives (moving needs that already), Editor where it would go.
		await holding(agent, team, async (ref, ctx) => {
			await ref.moveThing!({ thing: plan, from: at }, ctx);
			await needsAdmin(ref.moveThing!({ thing: guide, from: at }, ctx), "an Editor agent's move in refused");
		});
		await role(team, party, "admin");
		await holding(agent, team, async (ref, ctx) => ref.moveThing!({ thing: guide, from: at }, ctx));
	});

	it("opens a quiet place and lets one in there: people at Editor, agents at Admin", async () => {
		const { at, party, agent } = await session(pi);
		const ada = await person("Ada", at);
		const above = await board(pi, "Above", Guide.name);
		await store.setDefaults({ workspace: at, showsThings: false }, context);
		await holding(ada.principal, at, async (ref, ctx) => {
			await ref.hideThing!({ thing: above, shown: true }, ctx);
			assert.equal(above in (await givenAt(agent, at)), true);
			await ref.hideThing!({ thing: above, shown: false }, ctx);
			await ref.setShowsThings!({ shown: true }, ctx);
			await ref.setShowsThings!({ shown: false }, ctx);
		});
		await holding(agent, at, async (ref) => {
			assert.deepEqual([ref.hideThing, ref.setShowsThings], [undefined, undefined], "an Editor agent has neither");
		});
		await role(at, party, "admin");
		await holding(agent, at, async (ref, ctx) => {
			await ref.hideThing!({ thing: above, shown: true }, ctx);
			await ref.setShowsThings!({ shown: true }, ctx);
		});
		await holding({ kind: "server" }, pi, async (ref, ctx) => ref.removeThing!({ thing: above }, ctx));
	});

	it("a person's removal and move ask nothing more than before", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const things = [
			await board(team, "Defaults", Defaults.name),
			await board(team, "Guide", Guide.name),
			await board(team, "Login", Login.name),
		];
		await holding(ada.principal, team, async (ref, ctx) => {
			for (const thing of things) await ref.removeThing!({ thing }, ctx);
		});
		for (const thing of things) assert.equal(await stands(thing), false);
	});

	it("a quiet place hides every kind from people and agents alike, until its own switch shows one", async () => {
		const { at, party, agent } = await session(pi);
		await role(at, party, "admin");
		const ada = await person("Ada", at);
		const above = [await board(pi, "Defaults", Defaults.name), await board(pi, "Guide", Guide.name)];
		const guard = await board(pi, "Guard", Guard.name);
		await store.setDefaults({ workspace: at, showsThings: false }, context);
		for (const principal of [ada.principal, agent] as const) {
			const given = async () => {
				const answers = await givenAt(principal, at);
				return [...above, guard].map((thing) => thing in answers);
			};
			assert.deepEqual(await given(), [false, false, false], "hidden in the quiet place");
		}
		await holding(agent, at, async (ref, ctx) => {
			await ref.hideThing!({ thing: above[1]!, shown: true }, ctx);
		});
		assert.equal(above[1]! in (await givenAt(agent, at)), true);
		await holding({ kind: "server" }, pi, async (ref, ctx) => {
			for (const thing of [...above, guard]) await ref.removeThing!({ thing }, ctx);
		});
	});

	it("a kind whose plugin is gone asks what it asked, and a quiet place hides it still", async () => {
		const { at, agent } = await session(pi);
		const guide = await board(at, "Guide", Guide.name);
		const above = await board(pi, "Above", Guide.name);
		await store.setDefaults({ workspace: at, showsThings: false }, context);
		await w.reload(
			SPACES_PLUGIN,
			context,
			defineFacet(() => {}),
		);
		assert.equal(
			above in
				(await eventually(
					() => givenAt(agent, at),
					(given) => given[guide]?.version === 0,
				)),
			false,
			"hidden in the quiet place, its plugin gone",
		);
		await holding(agent, at, async (ref, ctx) =>
			needsAdmin(ref.removeThing!({ thing: guide }, ctx), "an Editor agent's removal refused, the plugin gone"),
		);
		assert.equal(await stands(guide), true);
		await w.reload(SPACES_PLUGIN, context, spacesFacet);
		await eventually(
			() => givenAt(agent, at),
			(given) => given[guide]?.version === 1,
		);
		await holding({ kind: "server" }, pi, async (ref, ctx) => ref.removeThing!({ thing: above }, ctx));
	});

	it("its rows and `PlaceNeeds` say it before any write, as its role changes", async () => {
		const { at, party, agent } = await session(pi);
		const plan = await board(at, "Plan");
		const guide = await board(at, "Guide", Guide.name);
		const said = () =>
			w.host.root(
				async (ctx) => {
					const list = await ctx.get(ThingsList, { workspace: at, kind: NO_KIND, from: "" });
					const watched = await list.list.watch(ctx);
					const rows = new Map(watched.value.rows.map((row) => [row.thing, row.places]));
					await watched.stop();
					const needs = await ctx.get(PlaceNeeds, { workspace: at, kind: Guide.name });
					return [rows.get(plan), rows.get(guide), needs.needs.value];
				},
				context,
				{ principal: agent },
			);
		assert.deepEqual(await said(), [true, false, "admin"]);
		await role(at, party, "admin");
		assert.deepEqual(await said(), [true, true, null]);
	});
});

describe("a kind asking a rung at the place (`placeAtLeast`)", () => {
	/** An agent to agent thing's shape: Admin at a place to hide, show, move or remove one there. */
	const guard = (workspace: WorkspaceId, name: string) => board(workspace, name, Guard.name);

	it("refuses an Editor Disable here, Enable here, removing and moving one, naming the rung", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ada = await person("Ada", pi);
		const above = await guard(pi, "Above");
		const here = await guard(team, "Here");
		// Hidden by server code, so Enable here has something to show.
		await store.setSwitch({ workspace: other, item: { kind: "thing", thing: above }, shown: false }, context);
		await holding(ada.principal, team, async (ref, ctx) => {
			await needsAdmin(ref.hideThing!({ thing: above, shown: false }, ctx), "an Editor's Disable here refused");
			await needsAdmin(ref.removeThing!({ thing: here }, ctx), "an Editor's removal refused");
		});
		await holding(ada.principal, other, async (ref, ctx) => {
			await needsAdmin(ref.hideThing!({ thing: above, shown: true }, ctx), "an Editor's Enable here refused");
		});
		// Admin where it lives (moving needs that already), Editor where it would go: the destination's rung refuses.
		await role(team, ada.party, "admin");
		await holding(ada.principal, other, async (ref, ctx) => {
			await needsAdmin(ref.moveThing!({ thing: here, from: team }, ctx), "an Editor's move in refused");
		});
		assert.deepEqual(
			w.rows("switches").map((row) => [row.workspace === other, row.shown]),
			[[true, 0]],
			"no switch written but server code's",
		);
		assert.equal((await store.things.one.page({ thing: here }, 1, context)).items.length, 1, "still there");
	});

	it("lets an Admin hide, show, move and remove one", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ann = await owner();
		const above = await guard(pi, "Above");
		const here = await guard(team, "Here");
		await holding(ann, team, async (ref, ctx) => {
			await ref.hideThing!({ thing: above, shown: false }, ctx);
			await ref.hideThing!({ thing: above, shown: true }, ctx);
		});
		await holding(ann, other, async (ref, ctx) => {
			await ref.moveThing!({ thing: here, from: team }, ctx);
			await ref.removeThing!({ thing: here }, ctx);
		});
		assert.deepEqual((await store.things.one.page({ thing: here }, 1, context)).items, []);
	});

	it("refuses by the write's structure first: a thing not living or coming down there is no question of its rung", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ada = await person("Ada", team);
		const elsewhere = await guard(other, "Elsewhere");
		await holding(ada.principal, team, async (ref, ctx) => {
			const structure = (key: string) => (error: unknown) =>
				isChordError(error, "invalid") &&
				(error.details as { message?: { key?: string } } | undefined)?.message?.key === key;
			await assert.rejects(
				ref.removeThing!({ thing: elsewhere }, ctx),
				structure("notHere"),
				"a removal of one living elsewhere refused as not here",
			);
			await assert.rejects(
				ref.hideThing!({ thing: elsewhere, shown: false }, ctx),
				structure("fromAboveOnly"),
				"a hide of one not coming down refused as not from above",
			);
		});
	});

	it("a quiet place hides it as any kind, until a caller of its rung shows it there", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const above = await guard(pi, "Above");
		const plan = await board(pi, "Plan");
		await holding(ada.principal, team, async (ref, ctx) => {
			await ref.setShowsThings!({ shown: false }, ctx);
		});
		/** The things of `kind` at the team as the server lists them, each with whether it is hidden there. */
		const listed = (kind: typeof Guard.name | typeof Board.name) =>
			w.host.root(async (ctx) => {
				const list = await ctx.get(ThingsList, { workspace: team, kind, from: "" });
				const watched = await list.list.watch(ctx);
				const rows = watched.value.rows.map((row) => [row.thing, row.hidden]);
				await watched.stop();
				return rows;
			}, context);
		assert.deepEqual(await listed(Guard.name), [[above, true]], "the guard hidden in the quiet place");
		assert.deepEqual(await listed(Board.name), [[plan, true]], "a board from above hidden there");
		await holding(ada.principal, team, async (ref, ctx) => {
			await needsAdmin(ref.hideThing!({ thing: above, shown: true }, ctx), "an Editor's Enable here refused");
			await role(team, ada.party, "admin");
			await ref.hideThing!({ thing: above, shown: true }, ctx);
		});
		assert.deepEqual(await listed(Guard.name), [[above, false]]);
	});

	it("says on each row whether the caller reaches it there (`places`), as their role changes; an uninstalled kind by its record", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const above = await guard(pi, "Above");
		const here = await guard(team, "Here");
		const plan = await board(team, "Plan");
		/** Each row of the team's management listing as Ada reads it: its `places`. */
		const places = () =>
			w.host.root(
				async (ctx) => {
					const list = await ctx.get(ManagedThingsList, { workspace: team, kind: NO_KIND, from: "" });
					const watched = await list.list.watch(ctx);
					const rows = Object.fromEntries(watched.value.rows.map((row) => [row.thing, row.places]));
					await watched.stop();
					list.release();
					return rows;
				},
				context,
				{ principal: ada.principal },
			);
		assert.deepEqual(await places(), { [above]: false, [here]: false, [plan]: true }, "an Editor: the board alone");
		await role(team, ada.party, "admin");
		assert.deepEqual(await places(), { [above]: true, [here]: true, [plan]: true }, "an Admin: every one");
		await role(team, ada.party, "editor");
		// The kinds' plugin gone: the guard asks what it recorded, the board nothing.
		await w.reload(
			BOARD_PATH,
			context,
			defineFacet(() => {}),
		);
		assert.deepEqual(
			await eventually(places, (rows) => rows[here] === false),
			{ [above]: false, [here]: false, [plan]: true },
			"uninstalled: the guard by its record",
		);
		await w.reload(BOARD_PATH, context, BOARD.facet);
	});

	it("lists no bare row an Editor can't act on: a guard they have None on, here or from above (`places`)", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const above = await guard(pi, "Above");
		const here = await guard(team, "Here");
		await role(pi, ada.party, "none", above);
		await role(team, ada.party, "none", here);
		/** The team's management listing as Ada reads it: each row's `letIn`. */
		const listed = () =>
			w.host.root(
				async (ctx) => {
					const list = await ctx.get(ManagedThingsList, { workspace: team, kind: Guard.name, from: "" });
					const watched = await list.list.watch(ctx);
					const rows = Object.fromEntries(watched.value.rows.map((row) => [row.thing, row.letIn]));
					await watched.stop();
					list.release();
					return rows;
				},
				context,
				{ principal: ada.principal },
			);
		assert.deepEqual(await listed(), {}, "an Editor: neither opened nor managed, no row");
		await role(team, ada.party, "admin");
		// Admin where it lives passes a None row on the one here (target §11): let in; the one from above bare, to hide.
		assert.deepEqual(await listed(), { [above]: false, [here]: true }, "an Admin: the one here, the one above bare");
	});

	it("says what placing a thing of a kind at a workspace asks (`PlaceNeeds`): the rung lacking, live", async () => {
		const other = await plain(pi, "Other");
		const away = await plain(pi, "Away");
		const ada = await person("Ada", other);
		/** Runs `fn` as Ada holding what placing a thing of `kind` at `at` asks of her. */
		const needing = <T>(
			at: WorkspaceId,
			kind: KindName,
			fn: (ref: Reference<typeof PlaceNeeds>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
		) =>
			w.host.root(
				async (ctx) => {
					const ref = await ctx.get(PlaceNeeds, { workspace: at, kind }, { readyTimeout: 500 });
					try {
						return await fn(ref, ctx);
					} finally {
						ref.release();
					}
				},
				context,
				{ principal: ada.principal },
			);
		assert.equal(await needing(other, Board.name, async (ref) => ref.needs.value), null, "a kind asking none");
		await needing(other, Guard.name, async (ref, ctx) => {
			assert.equal(ref.needs.value, "admin", "an Editor there lacks Admin");
			await role(other, ada.party, "admin");
			await until(ref.needs, (needs) => needs === null, within("Admin there", ctx));
			await role(other, ada.party, "editor");
			await until(ref.needs, (needs) => needs === "admin", within("Editor again", ctx));
		});
		await refused(
			needing(away, Guard.name, async () => {}),
			"forbidden",
		);
	});

	it("leaves every other kind to the place's ticks: an Editor hides and removes a board", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", pi);
		const above = await board(pi, "Above");
		const here = await board(team, "Here");
		await holding(ada.principal, team, async (ref, ctx) => {
			await ref.hideThing!({ thing: above, shown: false }, ctx);
			await ref.removeThing!({ thing: here }, ctx);
		});
	});
});

describe("admission's decisions", () => {
	it("an answer's decision goes with the answer", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team, "participant");
		const caller = callerKeyOf({ kind: "person", person: ada.person });
		const gone = await holding(ada.principal, team, async (ref, ctx) => {
			const gives = await w.host.get(Gives, { workspace: team, callerKey: caller }, context);
			const answer = new WeakRef(gives.answers.value[team]!);
			gives.release();
			// A new answer on Team's own thing replaces it: the old one, and its decision, are no one's any more.
			await role(team, ada.party, "editor");
			await until(ref.state, () => ref.hideThing !== undefined, within("Hide", ctx));
			return answer;
		});
		assert.ok(await collected([gone]));
	});
});

describe("the people calls (Share)", () => {
	it("records a row a person sets for others as `manual`, by them, which removing them can't reach (Mario)", async () => {
		const family = await plain(pi, "Family");
		const school = await plain(pi, "School");
		const wife = await person("Wife", family, "admin");
		// The kid shares School with her: the picker offers them to her.
		const kid = await person("Kid", school);
		await role(school, wife.party, "editor");
		await holding(wife.principal, family, async (ref, ctx) => {
			await ref.setRole!({ party: kid.party, role: "participant" }, ctx);
			const group = await ref.makeGroup!({ name: "Kids" }, ctx);
			await ref.setRole!({ party: { kind: "group", group }, role: "viewer" }, ctx);
			const rows = (await store.roles.at.page({ at: family }, 10, context)).items;
			const of = (party: Party) => rows.find((row) => partyKey(row.party) === partyKey(party));
			for (const party of [kid.party, { kind: "group", group } as const]) {
				assert.deepEqual(
					[of(party)?.source, of(party)?.by],
					[{ kind: "manual" }, { kind: "person", person: wife.person }],
				);
			}
			assert.equal(of(kid.party)?.role, "participant");
		});
	});

	it("sets and unsets a role, makes a group managed here with no row, and sets Private", async () => {
		const family = await plain(pi, "Family");
		const club = await plain(pi, "Club");
		const ann = await person("Ann", family);
		const leo = await person("Leo", club);
		await role(club, ann.party, "editor");
		await holding(ann.principal, family, async (ref, ctx) => {
			assert.equal(ref.setRole, undefined);
			await role(family, ann.party, "admin");
			await until(ref.state, () => ref.setRole !== undefined, within("Share", ctx));
			// Leo is offered to Ann: present in Club, where she is present too (whom the picker offers: picker.test.ts).
			await ref.setRole!({ party: leo.party, role: "editor" }, ctx);
			assert.equal((await store.roles.at.page({ at: family }, 10, context)).items.length, 2);
			await ref.unsetRole!({ party: leo.party }, ctx);
			assert.equal((await store.roles.at.page({ at: family }, 10, context)).items.length, 1);
			const group = await ref.makeGroup!({ name: "Kids" }, ctx);
			const [row] = (await store.groups.one.page({ group }, 1, context)).items;
			assert.deepEqual(row?.managedBy, { kind: "workspace", workspace: family });
			assert.equal(
				(await store.roles.ofParty.page({ partyKey: partyKey({ kind: "group", group }) }, 1, context)).items.length,
				0,
			);
			await ref.setPrivate!({ private: true }, ctx);
			await until(ref.info, (info) => shown(info).private, within("Private", ctx));
		});
	});

	it("refuses a party the pickers don't offer, a group managed elsewhere, the owner's row at Pi", async () => {
		const family = await plain(pi, "Family");
		const club = await plain(pi, "Club");
		const ann = await person("Ann", family, "admin");
		await role(club, ann.party, "admin");
		const stranger = await store.createPerson({ name: "Stranger", madeBy: BY }, context);
		const clubs = await store.makeWorkspaceGroup({ workspace: club, name: "Club's" }, context);
		// With a row at Club, where Ann is present: the picker offers it to her.
		await role(club, { kind: "group", group: clubs }, "viewer");
		await holding(ann.principal, family, async (ref, ctx) => {
			await refused(
				ref.setRole!({ party: { kind: "person", person: stranger }, role: "editor" }, ctx),
				"invalid",
				"notOffered",
			);
			await refused(
				ref.setRole!({ party: { kind: "group", group: clubs }, role: "editor" }, ctx),
				"invalid",
				"groupOutsideSubtree",
			);
		});
		const me = await owner();
		await holding(me, pi, async (ref, ctx) => {
			const party: Party = { kind: "person", person: me.person };
			await refused(ref.setRole!({ party, role: "editor" }, ctx), "invalid", "ownerRow");
		});
		assert.equal((await store.roles.at.page({ at: family }, 10, context)).items.length, 1);
	});

	it("gives a role on a thing only with Admin on it as seen from here: Admin where it lives, or a row on it", async () => {
		const family = await plain(pi, "Family");
		const inner = await plain(family, "Inner");
		const ann = await person("Ann", inner, "admin");
		const leo = await person("Leo", inner);
		const plan = await board(family, "Plan");
		const own = await board(inner, "Own");
		await holding(ann.principal, inner, async (ref, ctx) => {
			await ref.setRole!({ party: leo.party, role: "viewer", thing: own }, ctx);
			// From above, Ann's Admin at Inner reaches Participant on it (rule (c)): not hers to share.
			await refused(ref.setRole!({ party: leo.party, role: "viewer", thing: plan }, ctx), "forbidden");
			await role(family, ann.party, "admin", plan);
			await ref.setRole!({ party: leo.party, role: "viewer", thing: plan }, ctx);
		});
		assert.deepEqual(
			(await store.roles.ofParty.page({ partyKey: partyKey(leo.party) }, 10, context)).items
				.map((row) => row.at)
				.sort(),
			[inner, own, plan].sort(),
		);
	});

	it("makes a session Private in the commit that gives its agents a row outside it", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const session = await store.makeWorkspace(
			{ kind: TestSession.name, name: "S", workspace: team, input: {}, by: BY },
			context,
		);
		const line = async () => (await store.workspaces.one.page({ workspace: session }, 1, context)).items[0]!.private;
		assert.equal(await line(), false);
		await holding(ann.principal, team, async (ref, ctx) => {
			await ref.setRole!({ party: { kind: "agent", session: sessionOf(session) }, role: "viewer" }, ctx);
		});
		assert.equal(await line(), true);
	});

	it("invites to here or to a thing (Admin on it too), and revokes a link with the people it brought", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const own = await board(team, "Own");
		const plan = await board(pi, "Plan");
		await holding(ann.principal, team, async (ref, ctx) => {
			const here = await ref.invite!({ role: "editor" }, ctx);
			assert.ok(here.url.includes("#") && here.invite.length > 0);
			await ref.invite!({ role: "viewer", target: { thing: own }, uses: "unlimited" }, ctx);
			await refused(ref.invite!({ role: "viewer", target: { thing: plan } }, ctx), "forbidden");
			await ref.revokeInvite!({ invite: here.invite, removePeople: true }, ctx);
		});
	});
});

describe("moving a thing (`moveThing`, one commit)", () => {
	/** Team and Club under Pi, the plan living in Team with Kim's row on it, Ada Admin in Pi. */
	async function moving() {
		const team = await plain(pi, "Team");
		const club = await plain(pi, "Club");
		const ada = await person("Ada", pi, "admin");
		const kim = await person("Kim", team);
		const plan = await board(team, "Plan");
		await role(team, kim.party, "admin", plan);
		return { team, club, ada, kim, plan };
	}

	it("moves its one place; its rows go with it; no `deleted`", async () => {
		const { team, club, ada, kim, plan } = await moving();
		HOOKS.length = 0;
		await holding(ada.principal, club, (ref, ctx) => ref.moveThing!({ thing: plan, from: team }, ctx));
		assert.deepEqual(
			w
				.rows("places")
				.filter((row) => row.thing === plan)
				.map((row) => row.workspace),
			[club],
		);
		const rows = (await store.roles.at.page({ at: plan }, 10, context)).items;
		assert.deepEqual(
			rows.map((row) => partyKey(row.party)),
			[partyKey(kim.party)],
		);
		assert.deepEqual(HOOKS, []);
	});

	it("checks each end in the commit: Move here and at `from`, Share's check at `from`, living at `from`", async () => {
		const team = await plain(pi, "Team");
		const club = await plain(pi, "Club");
		const ada = await person("Ada", club);
		await role(team, ada.party, "participant");
		const plan = await board(team, "Plan");
		await holding(ada.principal, club, async (ref, ctx) => {
			// A Participant at Team: no Move there.
			await refused(ref.moveThing!({ thing: plan, from: team }, ctx), "invalid", "mayNotMove");
			// An Editor there, not let in on the plan (her own None row on it).
			await role(team, ada.party, "editor");
			await role(team, ada.party, "none", plan);
			await refused(ref.moveThing!({ thing: plan, from: team }, ctx), "invalid", "mayNotMove");
			// The security review before the release: Admin of a place she made, an Editor took in what she held less on.
			// An Editor let in on it, its Admin by a row on it, but no Share at Team: refused.
			await role(team, ada.party, "admin", plan);
			await refused(ref.moveThing!({ thing: plan, from: team }, ctx), "invalid", "mayNotMove");
			// Admin at Team: Share there and Admin on it.
			await store.unsetRole({ workspace: team, thing: plan, party: ada.party }, context);
			await role(team, ada.party, "admin");
			// Named from where it doesn't live: refused as such.
			await refused(ref.moveThing!({ thing: plan, from: club }, ctx), "invalid");
			await ref.moveThing!({ thing: plan, from: team }, ctx);
		});
		// Move lost here: the method goes with it.
		await holding(ada.principal, club, async (ref, ctx) => {
			await role(club, ada.party, "participant");
			await until(ref.state, () => ref.moveThing === undefined, within("Move gone", ctx));
		});
	});

	it("refuses a thing hidden on its way down from `from`, and a second override thing here", async () => {
		const team = await plain(pi, "Team");
		const inner = await plain(team, "Inner");
		const club = await plain(pi, "Club");
		const ada = await person("Ada", pi, "admin");
		const plan = await board(pi, "Plan");
		await store.setSwitch({ workspace: team, item: { kind: "thing", thing: plan }, shown: false }, context);
		// One in a sibling (a sideways move: no way down to hide it on), one here already.
		const defaults = [await board(club, "d", Defaults.name), await board(inner, "d", Defaults.name)];
		await holding(ada.principal, inner, async (ref, ctx) => {
			await refused(ref.moveThing!({ thing: plan, from: pi }, ctx), "invalid", "mayNotMove");
			await refused(ref.moveThing!({ thing: defaults[0]!, from: club }, ctx), "invalid", "oneHere");
		});
		assert.deepEqual(
			w
				.rows("places")
				.filter((row) => row.thing === plan)
				.map((row) => row.workspace),
			[pi],
		);
	});
});

describe("archiving a workspace right below (`archiveWorkspace`, Move in the parent)", () => {
	it("is given by the parent's Move only (no tick of its own), for people and agents alike, and the owner", async () => {
		assert.ok(
			ticksOf(Workspace)
				.find(({ name }) => name === "move")
				?.gives.includes("archiveWorkspace"),
		);
		assert.ok(!ticksOf(Workspace).some(({ name }) => name === "archive"));
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const ada = await person("Ada", team, "participant");
		await holding(ada.principal, team, async (ref, ctx) => {
			assert.equal(ref.archiveWorkspace, undefined);
			await role(team, ada.party, "editor");
			await until(ref.state, () => ref.archiveWorkspace !== undefined, within("Move", ctx));
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: kids, archived: true }, ctx), { archived: true });
			// Archived again, nothing to do: its value stays.
			const at = (await store.workspaces.one.page({ workspace: kids }, 1, context)).items[0]!.archivedAt;
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: kids, archived: true }, ctx), { archived: true });
			assert.equal((await store.workspaces.one.page({ workspace: kids }, 1, context)).items[0]!.archivedAt, at);
			await role(team, ada.party, "participant");
			await until(ref.state, () => ref.archiveWorkspace === undefined, within("Move gone", ctx));
		});
		// Checked again in the commit (Move gone while a call was on its way): refused, nothing written.
		const caller = { kind: "person", person: ada.person } as const;
		await refused(store.setArchived({ parent: team, workspace: kids, archived: false, caller }, context));
		assert.equal((await store.workspaces.one.page({ workspace: kids }, 1, context)).items[0]!.archivedAt > 0, true);
		const agent = { kind: "worker", session: ids.session("s1") } as const;
		await role(team, { kind: "agent", session: ids.session("s1") }, "participant");
		await holding(agent, team, async (ref) => assert.equal(ref.archiveWorkspace, undefined));
		await role(team, { kind: "agent", session: ids.session("s1") }, "editor");
		await holding(agent, team, async (ref, ctx) => {
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: kids, archived: false }, ctx), { archived: false });
			// Restored again, nothing to do.
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: kids, archived: false }, ctx), { archived: false });
		});
		const owner = { kind: "person", person: (await store.machineOwner({}, context)).person, name: "Ann" } as const;
		await holding(owner, team, async (ref, ctx) => {
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: kids, archived: true }, ctx), { archived: true });
		});
	});

	it("refuses what is no workspace right below: a thing living here, a grandchild, an unknown id; and checks in the commit", async () => {
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const inner = await plain(kids, "Inner");
		const owner = { kind: "person", person: (await store.machineOwner({}, context)).person, name: "Ann" } as const;
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: team, input: {}, by: BY }, context);
		await holding(owner, team, async (ref, ctx) => {
			for (const thing of [plan, inner, "nowhere"]) {
				await refused(
					ref.archiveWorkspace!({ workspace: ids.workspace(thing), archived: true }, ctx),
					"invalid",
					"notWorkspaceBelow",
				);
			}
			// Gone between the call and the commit (its removal and the archive race): refused, nothing written.
			const archiving = ref.archiveWorkspace!({ workspace: kids, archived: true }, ctx);
			const removing = store.removeWorkspace({ workspace: kids }, context);
			const settled = await Promise.allSettled([archiving, removing]);
			assert.equal(settled[1].status, "fulfilled");
		});
		// No method can name Pi: it has no parent.
		await holding(owner, pi, async (ref, ctx) => {
			await refused(ref.archiveWorkspace!({ workspace: pi, archived: true }, ctx), "invalid", "notWorkspaceBelow");
		});
	});

	it("restores only through the nearest live workspace above: a live one or an unknown id below is refused there", async () => {
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const inner = await plain(kids, "Inner");
		const club = await plain(pi, "Club");
		const owner = { kind: "person", person: (await store.machineOwner({}, context)).person, name: "Ann" } as const;
		await store.setArchived({ parent: team, workspace: kids, archived: true }, context);
		await holding(owner, pi, async (ref, ctx) => {
			// Team is live between Pi and Kids: Kids is restored through Team.
			await refused(
				ref.archiveWorkspace!({ workspace: kids, archived: false }, ctx),
				"invalid",
				"restoreFromNearest",
			);
			// A workspace that isn't below Pi's archive (Club, live), or none: nothing of it to restore here.
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: club, archived: false }, ctx), { archived: false });
			await refused(
				ref.archiveWorkspace!({ workspace: ids.workspace("nowhere"), archived: false }, ctx),
				"invalid",
				"notWorkspaceBelow",
			);
		});
		await holding(owner, club, async (ref, ctx) => {
			// Inner is archived, but not below Club.
			await refused(
				ref.archiveWorkspace!({ workspace: inner, archived: false }, ctx),
				"invalid",
				"notWorkspaceBelow",
			);
		});
		await holding(owner, team, async (ref, ctx) => {
			// Inner, through Team, the nearest live one above it: Kids between comes back with it.
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: inner, archived: false }, ctx), { archived: false });
		});
		const after = await (await w.host.get(Things, {}, context)).archivedOf({ workspaces: [kids, inner] }, context);
		assert.deepEqual(
			after.map(({ archived }) => archived),
			[false, false],
		);
	});

	it("races: a removal before it refuses it, after it goes as usual; a make in the child is refused", async () => {
		const team = await plain(pi, "Team");
		const owner = { kind: "person", person: (await store.machineOwner({}, context)).person, name: "Ann" } as const;
		await holding(owner, team, async (ref, ctx) => {
			for (const gone of ["removal", "removeWorkspace"]) {
				const kids = await plain(team, "Kids");
				if (gone === "removal") await store.removeWorkspace({ workspace: kids }, context);
				else await ref.removeWorkspace!({ workspace: kids }, ctx);
				await refused(
					ref.archiveWorkspace!({ workspace: kids, archived: true }, ctx),
					"invalid",
					"notWorkspaceBelow",
				);
				const later = await plain(team, "Later");
				await ref.archiveWorkspace!({ workspace: later, archived: true }, ctx);
				// An archived workspace right below is removed as a live one is.
				if (gone === "removal") await store.removeWorkspace({ workspace: later }, context);
				else await ref.removeWorkspace!({ workspace: later }, ctx);
				assert.ok(!w.rows("workspaces").some((row) => row.workspace === kids || row.workspace === later));
			}
			// A make in the child while it is archived: the make's commit finds no workspace there, nothing is made.
			const kids = await plain(team, "Kids");
			const gate = Promise.withResolvers<void>();
			MADE.gate = gate.promise;
			MADE.making.length = 0;
			const making = store.make({ kind: Seeded.name, name: "Seed", workspace: kids, input: {}, by: BY }, context);
			await eventually(
				() => MADE.making.length,
				(n) => n === 1,
			);
			await ref.archiveWorkspace!({ workspace: kids, archived: true }, ctx);
			gate.resolve();
			MADE.gate = undefined;
			await assert.rejects(making, /no workspace/);
			assert.ok(!w.rows("places").some((row) => row.workspace === kids));
		});
	});

	it("waits for a make in the subtree to run its `made`: refused until it has, then archived", async () => {
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const inner = await plain(kids, "Inner");
		const gate = Promise.withResolvers<void>();
		MADE.madeGate = gate.promise;
		const calls = MADE.calls;
		await store.make({ kind: Seeded.name, name: "Seed", workspace: inner, input: {}, by: BY }, context);
		await eventually(
			() => MADE.calls,
			(n) => n === calls + 1,
		);
		await refused(
			store.setArchived({ parent: team, workspace: kids, archived: true }, context),
			"invalid",
			"stillMaking",
		);
		gate.resolve();
		MADE.madeGate = undefined;
		await until(store.madePending, (pending) => pending.length === 0, within("made", context));
		assert.deepEqual(await store.setArchived({ parent: team, workspace: kids, archived: true }, context), {
			archived: true,
		});
	});

	it("makes it unreadable until restored: holders at and below it, of the workspaces and their things, denied as if it were none; restored, the same holds let in again", async () => {
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const inner = await plain(kids, "Inner");
		const ada = await person("Ada", team);
		const plan = await board(inner, "Plan");
		await w.host.root(
			async (ctx) => {
				const below = await ctx.get(Workspace, { workspace: inner }, { readyTimeout: 500 });
				const board = await ctx.get(Board.contract, { workspace: inner, thing: plan }, { readyTimeout: 500 });
				const parent = await ctx.get(Workspace, { workspace: team }, { readyTimeout: 500 });
				await parent.archiveWorkspace!({ workspace: kids, archived: true }, ctx);
				// Told in the archive's commit: no workspace of anyone's any more.
				assert.deepEqual([below.state.value.kind, board.state.value.kind], ["failed", "failed"]);
				assert.equal(parent.state.value.kind, "live");
				await refused(
					holding(ada.principal, kids, async () => null),
					"forbidden",
					"notGiven",
				);
				await parent.archiveWorkspace!({ workspace: kids, archived: false }, ctx);
				await until(below.state, (state) => state.kind === "live", within("Inner let in again", ctx));
				await until(board.state, (state) => state.kind === "live", within("the board let in again", ctx));
				assert.equal(below.info.value.name, "Inner");
			},
			context,
			{ principal: ada.principal },
		);
	});

	it("`Things.archivedOf` reads by key: archived (its own line or taken with one above), live, and unknown ids left out", async () => {
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const inner = await plain(kids, "Inner");
		const club = await plain(pi, "Club");
		await store.setArchived({ parent: team, workspace: kids, archived: true }, context);
		const things = await w.host.get(Things, {}, context);
		const loads = w.count(thingsPlugin.id("world-computes"));
		const answer = await things.archivedOf({ workspaces: [kids, inner, club, ids.workspace("nowhere")] }, context);
		assert.deepEqual(
			answer.sort((a, b) => (a.workspace < b.workspace ? -1 : 1)),
			[
				{ workspace: kids, archived: true },
				{ workspace: inner, archived: true },
				{ workspace: club, archived: false },
			].sort((a, b) => (a.workspace < b.workspace ? -1 : 1)),
		);
		// Never through the World.
		assert.equal(w.count(thingsPlugin.id("world-computes")), loads);
	});

	it("`Things.archivedOf` leaves out a workspace below a removed one (cut, not swept yet)", async (t) => {
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const inner = await plain(kids, "Inner");
		await store.setArchived({ parent: pi, workspace: team, archived: true }, context);
		const things = await w.host.get(Things, {}, context);
		const before = await things.archivedOf({ workspaces: [kids, inner] }, context);
		assert.deepEqual(
			before.map(({ workspace, archived }) => `${workspace === kids ? "kids" : "inner"} ${archived}`).sort(),
			["inner true", "kids true"],
		);
		// The removal's background sweep held (each clear refused, its job trying again later): the lines below Team's
		// cut line stay on disk.
		t.mock.method(console, "error", () => {});
		t.mock.method(TreeWrites.prototype, "clear", async () => {
			throw new Error("held");
		});
		await store.removeWorkspace({ workspace: team }, context);
		assert.ok(w.rows("workspaces").some((row) => row.workspace === inner));
		assert.deepEqual(await things.archivedOf({ workspaces: [kids, inner] }, context), []);
	});
});

describe("`info`'s defaults", () => {
	it("shows whether things from above show here and whether it is Private, live as they are set", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const session = await store.makeWorkspace(
			{ kind: TestSession.name, name: "S", workspace: team, input: {}, by: BY },
			context,
		);
		await holding(ada.principal, team, async (ref, ctx) => {
			assert.deepEqual([shown(ref.info.value).showsThings, shown(ref.info.value).private], [true, false]);
			await store.setDefaults({ workspace: team, showsThings: false }, context);
			// Her row is at Team itself: Private stops rows from above only.
			await store.setPrivate({ workspace: team, private: true }, context);
			await until(ref.info, (info) => !shown(info).showsThings && shown(info).private, within("the defaults", ctx));
		});
		// A workspace kind's `making` (here the session's) sets where things from above start.
		await role(session, ada.party, "editor");
		await holding(ada.principal, session, async (ref) => assert.equal(shown(ref.info.value).showsThings, false));
	});
});

describe("`makes` in the index", () => {
	it("is computed again only when what it reads changed: the caller's rung, the override things here, the catalog", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team, "participant");
		const makes = (ref: Reference<typeof Workspace>) => [...ref.makes!.value].sort().join();
		await holding(ada.principal, team, async (ref, ctx) => {
			await until(ref.makes!, (now) => !mayMake(now, Board), within("a Participant's", ctx));
			const before = makes(ref);
			const computed = w.count(thingsPlugin.id("world-makes"));
			// Commits that ask Team's views but change neither Ada's rung there nor its override things: none.
			for (const name of ["a", "b", "c"]) await board(team, name);
			await role(
				pi,
				{ kind: "person", person: await store.createPerson({ name: "Bo", madeBy: BY }, context) },
				"editor",
			);
			assert.equal(w.count(thingsPlugin.id("world-makes")), computed);
			assert.equal(makes(ref), before);
			await role(team, ada.party, "editor");
			await until(ref.makes!, (now) => mayMake(now, Board), within("an Editor's", ctx));
			assert.ok(w.count(thingsPlugin.id("world-makes")) > computed);
		});
	});

	it("follows a workspace kind registered and removed, asking the views once each way", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		await holding(ada.principal, team, async (ref, ctx) => {
			await until(ref.makes!, (makes) => mayMake(makes, TestSession), within("the session", ctx));
			await w.reload(SPACES_PLUGIN, context, spacesFacetOf({ session: false }));
			await until(ref.makes!, (makes) => !mayMake(makes, TestSession), within("removed", ctx));
			await w.reload(SPACES_PLUGIN, context, spacesFacet);
			await until(ref.makes!, (makes) => mayMake(makes, TestSession), within("back", ctx));
		});
	});

	it("asks the views once when a workspace kind's registration changes what they read, never when it changes nothing", async () => {
		await w.close(context);
		w = await world(context, [{ name: EXTRA_PLUGIN, facet: extraFacetOf(true) }]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		await holding(ada.principal, team, async (ref, ctx) => {
			await until(ref.makes!, (makes) => mayMake(makes, Extra), within("Extra", ctx));
			const asked = w.count(thingsPlugin.id("world-asks"));
			// Reloaded with a new registration of `Extra` (a hook added), then removed: the reload's catalog says the same
			// (no view asked), the removal's not.
			const hooks = await w.host.registry(KindHooks, context);
			const before = hooks.value.get(Extra.name)?.value;
			await w.reload(EXTRA_PLUGIN, context, extraFacetOf(true, true));
			await until(hooks, (now) => now.get(Extra.name)?.value !== before, context);
			await w.reload(EXTRA_PLUGIN, context, extraFacetOf(false));
			await until(ref.makes!, (makes) => !mayMake(makes, Extra), within("removed", ctx));
			const once = w.count(thingsPlugin.id("world-asks")) - asked;
			await w.reload(EXTRA_PLUGIN, context, extraFacetOf(true));
			await until(ref.makes!, (makes) => mayMake(makes, Extra), within("back", ctx));
			assert.ok(once > 0);
			assert.equal(w.count(thingsPlugin.id("world-asks")) - asked, 2 * once);
		});
	});
});

// Workspace.children and inert ancestors (target §8): the children list, the inert holds, the paths they follow.

const level = (parent: WorkspaceId, name: string, kind: string = TestArea.name) =>
	store.makeWorkspace({ kind: ids.kind(kind), workspace: parent, name, input: {}, by: BY }, context);

/** A person put into each of `where`: their principal, party and id. */
async function member(name: string, ...where: readonly string[]) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	for (const at of where) await role(ids.workspace(at), party, "editor");
	const principal: PiRoamPrincipal = { kind: "person", person: id, name };
	return { principal, party, id };
}

/** A hold of `Workspace`, its children followed (the level expanded). */
type ExpandedHold = {
	readonly ref: Reference<typeof Workspace>;
	info(): WorkspaceInfo;
	children(): readonly ChildRow[];
};

/** Runs `fn` as `principal` holding workspace `at` (`""`: Pi), its `info` and `children` followed. */
function expanded(
	principal: PiRoamPrincipal,
	at: WorkspaceId,
	fn: (held: ExpandedHold, ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(Workspace, { workspace: at }, { readyTimeout: 500 });
			(await ref.children.watch(ctx)).start(async () => {});
			await until(ref.children, (list) => list !== undefined, within("the children", ctx));
			await fn({ ref, info: () => ref.info.value, children: () => ref.children.value.rows }, ctx);
		},
		context,
		{ principal },
	);
}

/** The names of `rows`, sorted (a whole list comes by key). */
const childNames = (rows: readonly ChildRow[]) => rows.map(({ name }) => name).sort();

/** The names of `rows` with how the holder stands there. */
const stands = (rows: readonly ChildRow[]) => rows.map(({ name, presence }) => `${name}:${presence.kind}`).sort();

/** Waits until `held`'s children are named `expected` (sorted). */
const childrenShow = (held: ExpandedHold, expected: readonly string[], ctx: Ctx<PiRoamPrincipal>) =>
	until(
		held.ref.children,
		(list) => list !== undefined && childNames(list.rows).join() === [...expected].sort().join(),
		within(expected.join() || "none", ctx),
	);

describe("a workspace's children", () => {
	it("lists the children the holder is present in, whole and live, each change in its commit", async () => {
		const team = await level(pi, "Team");
		const ann = await member("Ann", team);
		await level(team, "zoo");
		const apple = await level(team, "Apple");
		await level(team, "Äpfel", TestLeaf.name);
		const secret = await level(team, "Secret");
		await store.setPrivate({ workspace: secret, private: true }, context);
		await expanded(ann.principal, team, async (held, ctx) => {
			assert.deepEqual(childNames(held.children()), ["Apple", "zoo", "Äpfel"]);
			const row = held.children().find(({ workspace }) => workspace === apple)!;
			assert.equal(row.kind, TestArea.name);
			assert.equal(row.presence.kind, "present");
			// Each change is in the list once its write answers: told in its commit.
			await store.renameWorkspace({ workspace: apple, name: "Banana" }, context);
			assert.deepEqual(childNames(held.children()), ["Banana", "zoo", "Äpfel"]);
			const made = await level(team, "Made");
			assert.deepEqual(childNames(held.children()), ["Banana", "Made", "zoo", "Äpfel"]);
			// Made Private: Ann isn't present there any more, nor on a path below it; given a row there: she is.
			await store.setPrivate({ workspace: apple, private: true }, context);
			await childrenShow(held, ["Made", "zoo", "Äpfel"], ctx);
			await role(secret, ann.party, "editor");
			await childrenShow(held, ["Made", "Secret", "zoo", "Äpfel"], ctx);
			await store.setArchived({ parent: team, workspace: made, archived: true }, context);
			assert.deepEqual(childNames(held.children()), ["Secret", "zoo", "Äpfel"]);
			await store.setArchived({ parent: team, workspace: made, archived: false }, context);
			assert.deepEqual(childNames(held.children()), ["Made", "Secret", "zoo", "Äpfel"]);
			await store.removeWorkspace({ workspace: made }, context);
			assert.deepEqual(childNames(held.children()), ["Secret", "zoo", "Äpfel"]);
		});
	});

	// Page audit round 2 (base-things M5): the move dialog read the page's catalog to tell a leaf; the row says it now.
	it("says which children hold no workspaces, by the server's catalog, live as a workspace kind goes and comes back", async () => {
		await w.close(context);
		w = await world(context, [{ name: EXTRA_PLUGIN, facet: extraFacetOf(true) }]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const team = await level(pi, "Team");
		const ann = await member("Ann", team);
		await level(team, "Area");
		await level(team, "Leaf", TestLeaf.name);
		await level(team, "Extra", Extra.name);
		const leaves = (held: ExpandedHold) =>
			held
				.children()
				.map(({ name, leaf }) => `${name}:${leaf}`)
				.sort()
				.join();
		await expanded(ann.principal, team, async (held, ctx) => {
			assert.equal(leaves(held), "Area:false,Extra:false,Leaf:true", "the leaf kind's child holds none");
			await w.reload(EXTRA_PLUGIN, context, extraFacetOf(false));
			await until(
				held.ref.children,
				() => leaves(held) === "Area:false,Extra:true,Leaf:true",
				within("Extra's kind gone: it holds none", ctx),
			);
			await w.reload(EXTRA_PLUGIN, context, extraFacetOf(true));
			await until(
				held.ref.children,
				() => leaves(held) === "Area:false,Extra:false,Leaf:true",
				within("Extra's kind back", ctx),
			);
		});
	});

	it("follows a child's facts and marks no list but a watched one: unwatched, nothing is attached", async () => {
		const team = await level(pi, "Team");
		const ann = await member("Ann", team);
		const kid = await level(team, "Kid");
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: team }, { readyTimeout: 500 });
				await until(ref.info, (info) => info.present, within("the info", ctx));
				// ExpandedHold, not watched: no children view attached.
				const before = engine.views.held().views;
				const watch = await ref.children.watch(ctx);
				watch.start(async () => {});
				await until(ref.children, (list) => list !== undefined, within("the children", ctx));
				assert.equal(engine.views.held().views, before + 1);
				await store.setFacts(
					{
						row: kid,
						kind: TestArea.name,
						touchedAt: ids.epochMs(1234),
						attention: "working",
					},
					context,
				);
				const presence = ref.children.value.rows[0]!.presence;
				assert.deepEqual(presence.kind === "present" ? [presence.touchedAt, presence.attention] : [], [
					1234,
					"working",
				]);
				await watch.stop();
				await until(ref.state, () => engine.views.held().views === before, within("the view let go", ctx));
			},
			context,
			{ principal: ann.principal },
		);
	});

	it("tells the holder its own info, its parent an id, Pi's null; its row's facts only to `activity`, live", async () => {
		const team = await level(pi, "Team");
		const ann = await member("Ann", pi);
		await expanded(ann.principal, team, async (held, ctx) => {
			const info = held.info();
			assert.equal(info.present && info.parent, pi);
			// Followed while watched, as a page reading it follows it.
			const activity = held.ref.activity!;
			(await activity.watch(ctx)).start(async () => {});
			const first = await until(activity, (now) => now !== undefined, within("the first facts", ctx));
			assert.ok(first.touchedAt > 0);
			assert.deepEqual([first.attention, first.summary], ["none", null]);
			await store.setFacts(
				{
					row: team,
					kind: TestArea.name,
					touchedAt: ids.epochMs(77),
					attention: "needs-you",
				},
				context,
			);
			await until(activity, (now) => now.touchedAt === 77, within("the facts", ctx));
			assert.equal(activity.value.attention, "needs-you");
			// `info` shows none of it: the same object as before the facts changed.
			assert.ok(held.info() === info);
		});
		await expanded(ann.principal, pi, async (held) => assert.equal(held.info().parent, null));
	});

	it('holds Pi for `""` (`useWorkspace(PI_WORKSPACE)`), its info Pi\'s real id', async () => {
		const team = await level(pi, "Team");
		const ann = await member("Ann", team);
		await expanded(ann.principal, ids.workspace(""), async (held) => {
			assert.deepEqual([held.info().workspace, held.info().present], [pi, false]);
			assert.deepEqual(stands(held.children()), ["Team:present"]);
		});
	});

	it("lets go of a hold and its children view (GC)", async () => {
		const team = await level(pi, "Team");
		const ann = await member("Ann", team);
		const weak = await (async () => {
			let ref: WeakRef<object> | undefined;
			await expanded(ann.principal, team, async (held) => {
				ref = new WeakRef(held.ref);
			});
			return ref!;
		})();
		assert.ok(await collected([weak]));
		assert.equal(engine.views.held().views, 0);
	});

	it("detaches each attachment unbound, as Chord's ordered source calls it", async () => {
		const team = await level(pi, "Team");
		const ann = await member("Ann", team);
		const observer = { advance() {}, end() {} };
		const viewer = { kind: "person", person: ann.id } as const;
		const { detach: children } = (await engine.attachChildren({ workspace: team, viewer }, observer))!;
		const { detach: onPath } = (await engine.attachOnPath(team, viewer, observer))!;
		const { detach: line } = (await engine.attachLine(team, observer))!;
		// The whole lists' sources (things, the share list, the picker), the archive list's, a Selection's view.
		const asker = viewer;
		const lists = await Promise.all([
			engine.attachList({ list: "things", workspace: team, asker, kind: NO_KIND, from: "" }, observer),
			engine.attachList({ list: "share", workspace: team, asker, thing: "" }, observer),
			engine.attachList({ list: "picker", workspace: team, asker, purpose: "people" }, observer),
		]);
		const { detach: archived } = (await engine.attachArchived(
			{ kind: "below", workspace: team, caller: viewer },
			observer,
		))!;
		const { detach: selection } = (await engine.attachView(
			{ selection: "test.none", viewer: { kind: "person", person: ann.id }, workspace: team },
			observer,
		))!;
		const detaches = [children, onPath, line, archived, selection, ...lists.map((list) => list!.detach)];
		for (const detach of detaches) detach();
		assert.deepEqual([engine.views.held().views, engine.held().paths, engine.held().views], [0, 0, 0]);
	});

	it("says each present child's own access: Private, and how many it gives a role itself, live for every viewer", async () => {
		const team = await level(pi, "Team");
		const ann = await member("Ann", team);
		const kid = await level(team, "Kid");
		const other = await level(team, "Other");
		const secret = await level(team, "Secret");
		await store.setPrivate({ workspace: secret, private: true }, context);
		// Counted at Kid: Kim and Crew. Not: Ann (the viewer), Lou's None, the owner, Bob's row above it.
		const kim = await person("Kim", kid);
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await role(kid, { kind: "group", group: crew }, "viewer");
		await role(kid, ann.party, "admin");
		await person("Lou", kid, "none");
		await role(kid, { kind: "person", person: (await owner()).person }, "editor");
		await person("Bob", team);
		// Ann present at Secret by her own row there: Private, nobody else in it.
		await role(secret, ann.party, "editor");
		const accessOf = (held: ExpandedHold) =>
			held
				.children()
				.map(({ name, presence }) =>
					presence.kind === "present" ? `${name}:${presence.access.private}:${presence.access.count}` : name,
				)
				.sort()
				.join();
		await expanded(ann.principal, team, async (held, ctx) => {
			const shows = (expected: string, why: string) =>
				until(held.ref.children, () => accessOf(held) === expected, within(why, ctx));
			assert.equal(accessOf(held), "Kid:false:2,Other:false:0,Secret:true:0");
			// A row at Other names someone else: Ann's row there is told all the same.
			const zed = await person("Zed", other);
			await shows("Kid:false:2,Other:false:1,Secret:true:0", "a row given at Other");
			await role(kid, kim.party, "none");
			await shows("Kid:false:1,Other:false:1,Secret:true:0", "Kim's row at Kid turned None");
			// Zed made an owner: owners reach every place, so his row counts no more.
			await store.setOwner({ person: zed.person, owner: true }, context);
			await shows("Kid:false:1,Other:false:0,Secret:true:0", "Zed an owner");
			await store.setPrivate({ workspace: kid, private: true }, context);
			await shows("Kid:true:1,Other:false:0,Secret:true:0", "Kid made Private");
		});
	});
});

describe("inert ancestors", () => {
	/** Kim's tree: Pi › Coding › p3 › Deploy fix, and Pi › Family › Gran's chat; Leo present in Coding. */
	async function tree() {
		const coding = await level(pi, "Coding");
		const p3 = await level(coding, "p3");
		const deploy = await level(p3, "Deploy fix", TestLeaf.name);
		const family = await level(pi, "Family");
		const gran = await level(family, "Gran's chat", TestLeaf.name);
		const quiet = await level(pi, "Quiet");
		return { coding, p3, deploy, family, gran, quiet };
	}

	it("holds the workspaces on a person's path inert, their children toward presence only, nothing else", async () => {
		const { coding, p3, deploy, family, gran } = await tree();
		await level(coding, "Other project");
		const kim = await member("Kim", deploy, gran);
		await expanded(kim.principal, pi, async (held) => {
			assert.deepEqual(held.info(), {
				present: false,
				workspace: pi,
				name: "Root",
				kind: ids.kind("pi.things.pi"),
				parent: null,
				opensWith: null,
			});
			// Quiet is on no path of hers: not listed.
			assert.deepEqual(stands(held.children()), ["Coding:inert", "Family:inert"]);
			assert.equal(held.ref.makes, undefined);
			assert.equal(held.ref.activity, undefined);
			assert.equal(withTicks(held.ref, "make"), undefined);
			assert.equal(held.ref.makeWorkspace, undefined);
		});
		await expanded(kim.principal, coding, async (held) => {
			assert.deepEqual(held.info(), {
				present: false,
				workspace: coding,
				name: "Coding",
				kind: TestArea.name,
				parent: pi,
				opensWith: null,
			});
			assert.deepEqual(stands(held.children()), ["p3:inert"]);
		});
		await expanded(kim.principal, p3, async (held) => {
			const [row] = held.children();
			assert.equal(row?.workspace, deploy);
			assert.equal(row?.presence.kind, "present");
		});
		await expanded(kim.principal, deploy, async (held) => assert.equal(held.info().present, true));
		await expanded(kim.principal, family, async (held) =>
			assert.deepEqual(stands(held.children()), ["Gran's chat:present"]),
		);
	});

	it("gives an inert holder no method and no list of things; off every path, the refusal of a missing workspace", async () => {
		const { p3, deploy, quiet } = await tree();
		const kim = await member("Kim", deploy);
		await expanded(kim.principal, p3, async (held) => {
			assert.deepEqual(
				[held.ref.setShowsThings, held.ref.setRole, held.ref.setName],
				[undefined, undefined, undefined],
			);
			assert.deepEqual([...held.ref.granted], []);
		});
		await refused(
			w.host.root(
				async (ctx) =>
					void (await ctx.get(ThingsList, { workspace: p3, kind: NO_KIND, from: "" }, { readyTimeout: 500 })).list
						.value,
				context,
				{
					principal: kim.principal,
				},
			),
			"forbidden",
		);
		// Off every path: the same refusal as a workspace that doesn't exist.
		assert.deepEqual(
			await refusalOf(kim.principal, quiet),
			await refusalOf(kim.principal, ids.workspace("no-such-workspace")),
		);
	});

	it("never holds a present workspace inert: Leo present in Coding is present at p3", async () => {
		const { coding, p3, deploy } = await tree();
		const leo = await member("Leo", coding, deploy);
		await expanded(leo.principal, p3, async (held) => assert.equal(held.info().present, true));
		await expanded(leo.principal, pi, async (held) => assert.deepEqual(stands(held.children()), ["Coding:present"]));
	});

	it("denies the holds above in the commit that takes the person out, unless another presence keeps them", async () => {
		const { coding, p3, deploy, family, gran } = await tree();
		const kim = await member("Kim", deploy, gran);
		await expanded(kim.principal, pi, async (atPi, ctx) => {
			await w.host.root(
				async (cctx) => {
					const ref = await cctx.get(Workspace, { workspace: coding }, { readyTimeout: 500 });
					await until(ref.info, (info) => !info.present, within("inert", cctx));
					await store.unsetRole({ workspace: deploy, party: kim.party }, context);
					// In that commit: Coding's hold denied, Pi's children without Coding; Family kept by Gran's chat.
					assert.equal(ref.state.value.kind, "failed");
					assert.deepEqual(stands(atPi.children()), ["Family:inert"]);
					assert.equal(atPi.info().present, false);
				},
				context,
				{ principal: kim.principal },
			);
			await store.unsetRole({ workspace: gran, party: kim.party }, context);
			await until(atPi.ref.state, (state) => state.kind === "failed", within("Pi denied", ctx));
			assert.ok(p3 && family);
		});
	});

	it("holds a group member's and a session agent's path inert, as a person's", async () => {
		const { coding, p3, deploy } = await tree();
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await role(deploy, { kind: "group", group: crew }, "editor");
		const bo = await member("Bo");
		await store.addToGroup({ group: crew, person: bo.id, source: BY }, context);
		await expanded(bo.principal, coding, async (held) => assert.deepEqual(stands(held.children()), ["p3:inert"]));
		const agent = { kind: "worker", session: sessionOf(deploy) } as const;
		await role(deploy, { kind: "agent", session: sessionOf(deploy) }, "editor");
		await expanded(agent, coding, async (held) => {
			assert.equal(held.info().present, false);
			assert.deepEqual(stands(held.children()), ["p3:inert"]);
		});
		await expanded(agent, p3, async (held) => assert.deepEqual(stands(held.children()), ["Deploy fix:present"]));
	});
});

describe("the paths to presence", () => {
	it("follow a role given, a role unset, a group membership, a Private flag and a removal", async () => {
		const team = await level(pi, "Team");
		const a = await level(team, "A");
		const b = await level(team, "B");
		const kim = await member("Kim");
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await role(team, kim.party, "editor");
		await store.setPrivate({ workspace: a, private: true }, context);
		await store.setPrivate({ workspace: b, private: true }, context);
		await store.unsetRole({ workspace: team, party: kim.party }, context);
		await role(a, kim.party, "editor");
		await expanded(kim.principal, team, async (held, ctx) => {
			assert.deepEqual(stands(held.children()), ["A:present"]);
			// A group membership: Crew has a row at B.
			await role(b, { kind: "group", group: crew }, "editor");
			await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
			await childrenShow(held, ["A", "B"], ctx);
			await store.removeFromGroup({ group: crew, person: kim.id, source: BY }, context);
			await childrenShow(held, ["A"], ctx);
			// B no longer Private, but Kim is present nowhere above it.
			await store.setPrivate({ workspace: b, private: false }, context);
			assert.deepEqual(childNames(held.children()), ["A"]);
			// Her row at A unset: Team leaves her path; her hold of it is denied.
			await store.unsetRole({ workspace: a, party: kim.party }, context);
			await until(held.ref.state, (state) => state.kind === "failed", within("Team denied", ctx));
		});
		// A removed workspace takes its paths with it.
		await role(a, kim.party, "editor");
		await expanded(kim.principal, team, async (held, ctx) => {
			await store.removeWorkspace({ workspace: a }, context);
			await until(held.ref.state, (state) => state.kind === "failed", within("Team denied", ctx));
		});
	});

	it("follow a group's put-in after the person joined it (their paths refiled by their groups)", async () => {
		const team = await level(pi, "Team");
		const b = await level(team, "B");
		const c = await level(b, "C");
		const kim = await member("Kim", team);
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await store.setPrivate({ workspace: b, private: true }, context);
		await expanded(kim.principal, team, async (held, ctx) => {
			assert.deepEqual(childNames(held.children()), []);
			// Kim joins Crew first; only then is Crew given a row, below B: B leads toward her presence.
			await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
			await role(c, { kind: "group", group: crew }, "editor");
			await until(held.ref.children, (list) => stands(list.rows).join() === "B:inert", within("B inert", ctx));
		});
	});

	it("leave a workspace cut by a removal in its commit: its subtree is on no path while it is cleared", async () => {
		const team = await level(pi, "Team");
		const a = await level(team, "A");
		const c = await level(a, "C");
		const kim = await member("Kim", c);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: a }, { readyTimeout: 500 });
				await until(ref.info, (info) => !info.present, within("inert", ctx));
				await store.removeWorkspace({ workspace: a }, context);
				// In the cut's commit: denied, not held inert while the rows below are cleared in the background.
				assert.equal(ref.state.value.kind, "failed");
			},
			context,
			{ principal: kim.principal },
		);
	});

	it("builds an asker's paths once per change that can move them, O(memberships x depth)", async () => {
		const team = await level(pi, "Team");
		const deep = await level(await level(await level(team, "L1"), "L2"), "L3");
		const kim = await member("Kim", deep);
		await expanded(kim.principal, team, async () => {
			const built = w.count(thingsPlugin.id("world-paths"));
			// Someone else's row and a rename: her paths aren't built again.
			const bo = await member("Bo", team);
			await store.renameWorkspace({ workspace: team, name: "Crew" }, context);
			assert.equal(w.count(thingsPlugin.id("world-paths")), built);
			await role(team, kim.party, "editor");
			assert.equal(w.count(thingsPlugin.id("world-paths")), built + 1);
			assert.ok(bo);
		});
	});
});

/** The refusal `principal` gets holding workspace `at`: its code and its message's key. */
async function refusalOf(principal: PiRoamPrincipal, at: WorkspaceId): Promise<unknown> {
	try {
		await w.host.root(
			async (ctx) => void (await ctx.get(Workspace, { workspace: at }, { readyTimeout: 500 })).info.value,
			context,
			{
				principal,
			},
		);
		return "held";
	} catch (error) {
		const details = error as {
			readonly code?: string;
			readonly details?: { readonly message?: { readonly key?: string } };
		};
		return [details.code, details.details?.message?.key];
	}
}

describe("a removal through the parent (Astra, ERNDL-1343 round 1)", () => {
	it("carries the parent into the writer, which checks it at its turn", async (t) => {
		const team = await plain(pi, "Team"),
			child = await plain(team, "Child");
		const owner = { kind: "person" as const, person: (await store.machineOwner({}, context)).person, name: "Ann" };
		// Inspect the writer's inputs only: no removal takes place in this test.
		const writer = t.mock.method(TreeWrites.prototype, "cut", async () => null);
		await holding(owner, team, (ref, ctx) => ref.removeWorkspace!({ workspace: child }, ctx));
		assert.equal(writer.mock.calls.length, 1);
		const args = writer.mock.calls[0]!.arguments.slice(2);
		assert.ok(
			JSON.stringify(args).includes(team),
			"a cut asked through a parent carries that parent, not only the child id",
		);
	});

	it("refuses a removal through a parent the workspace has moved away from", async () => {
		const team = await plain(pi, "Team"),
			other = await plain(pi, "Other"),
			child = await plain(team, "Child");
		await store.moveWorkspace({ parent: team, workspace: child, to: other }, context);
		await assert.rejects(
			store.removeWorkspace({ parent: team, workspace: child }, context),
			/is not a workspace below/,
		);
		assert.ok((await store.workspaces.one.page({ workspace: child }, 1, context)).items.length === 1, "it stays");
	});
});
