// The `Workspace` object (`workspace-object.ts`, target §8, §14): everyone present is let in with zero workspace ticks
// (`present` only) and sees `info` (its name, workspace kind, parent's id and its row's facts), `makes` and `children`
// (the level whole and live, followed only while watched; Pi's for `""`); one on a path to where they are present is
// held inert (`info` without facts, children toward their presence, no `makes`, no method), denied in the commit that
// takes that path away; anyone else is denied as for a missing workspace; each workspace tick gives its methods (Link:
// `linkThing`/`unlinkThing`; Hide: `hideThing`/`setShowsThings`; Rename: `renameThing`/`setView`,
// `renameWorkspace`/`setWorkspaceView`), live; `linkThing` checks both ends (Link here, and Link where the thing comes
// from above with the caller let in on it there) and refuses a thing hidden between; `unlinkThing` takes a link (its
// last deletes the thing), `removeWorkspace` a workspace right below; `hideThing` hides only what comes from above;
// `renameThing` and `setView` only what is linked here, `renameWorkspace` and `setWorkspaceView` a live workspace right
// below, and a rename reaches the holder's `info`. Workspace and Make ticks never come down. `moveThing` is one commit
// checked at both ends (Link, let in at `from`, not hidden on the way down, not linked here, one nearest-stacking
// thing), its defaults but `without`, atomic; `unlinkThing`'s `expect` is compared in the commit; `archiveWorkspace`
// (the parent's Link) archives a workspace right below or restores one through the nearest live workspace above, races
// and repeats included, waits for a make's `made`, and makes it and what is below unreadable until restored (holders
// denied, let in again); `Things.archivedOf` by key; `info` shows the switches and the inherited app (following its
// member); `makes` is computed again only when its rows, the caller's parties or the catalog changed, and a member's
// registration asks the views only when it changes what they read.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type ChildRow,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	obj,
	type P4Principal,
	type Reference,
	ThingsList,
	ticksOf,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import { collected, eventually, within } from "../../../test/until.ts";
import { Gives, KindHooks, Things, ThingsStore } from "../contract.server.ts";
import { type Party, partyKey, type Source } from "../contract.ts";
import { defineThing } from "../kind.ts";
import { MAKE_ANY, makeTick, mayMake } from "../makes.ts";
import { thingServer, workspaceServer } from "../thing-server.ts";
import { TickWrites } from "../ticks.ts";
import { TreeWrites } from "../tree.ts";
import { defineWorkspace, Workspace, type WorkspaceInfo } from "../workspace.ts";
import { World as TheWorld } from "../world.ts";
import { refused } from "./kind-server.ts";
import {
	Board,
	Defaults,
	HOOKS,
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

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let engine: TheWorld;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	({ w, engine } = await worldWithEngine(context));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A workspace kind a plugin of its own registers: nothing else (no thing kind). */
const Extra = defineWorkspace("test.extra", { leaf: false, makers: "anyone", input: obj({}) });

/** A workspace kind with an app view, registered by `Extra`'s plugin too. */
const ExtraApp = defineWorkspace("test.extra-app", {
	leaf: false,
	makers: "anyone",
	input: obj({}),
	app: "test.extra-view",
});

/**
 * The plugin that installs `Extra` and `ExtraApp` (or, `installed: false`, nothing: as after its removal);
 * `withMaking` gives `Extra` a `making` hook (a new registration whose data, what the make catalog reads, stays the
 * same).
 */
const EXTRA_PLUGIN = "p4-test-extra";

/** `Extra`'s plugin's server facet. */
const extraFacetOf = (installed: boolean, withMaking = false) =>
	defineFacet((host) => {
		if (!installed) return;
		workspaceServer(host, Extra, withMaking ? { making: async () => {} } : {});
		workspaceServer(host, ExtraApp, {});
	});

/** A plain workspace under `parent`. */
const plain = (parent: string, name: string) =>
	store.makeWorkspace({ kind: "things.plain", workspace: parent, name, input: {}, by: BY }, context);

/** A person put into `workspace`; their principal and party. */
async function person(name: string, workspace: string): Promise<{ principal: P4Principal; party: Party }> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	await store.putParty({ workspace, party, source: BY }, context);
	return { principal: { kind: "person", id, name }, party };
}

/** Gives `party` the workspace ticks `ticks` at `workspace` itself (item 88). */
const give = (workspace: string, party: Party, ticks: string[], gives = true) =>
	store.setTicks(
		{ source: BY, ticks: ticks.map((tick) => ({ workspace, thing: workspace, party, tick, gives })) },
		context,
	);

/** Runs `fn` as `principal` holding `workspace`'s `Workspace`. */
function holding<T>(
	principal: P4Principal,
	workspace: string,
	fn: (ref: Reference<typeof Workspace>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return w.host.root(async (ctx) => fn(await ctx.get(Workspace, { workspace }, { readyTimeout: 500 }), ctx), context, {
		principal,
	});
}

/** A present holder's info (its facts, defaults and app): an inert one fails the test. */
function shown(info: WorkspaceInfo): Extract<WorkspaceInfo, { readonly present: true }> {
	assert.ok(info.present, "a present holder's info");
	return info;
}

describe("who is let in", () => {
	it("lets in everyone present with zero workspace ticks (`present` only), showing `info`; its parent an id", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const leo = await person("Leo", pi);
		await holding(ada.principal, team, async (ref) => {
			// `present` and the member it gives, `makes`: no workspace tick.
			assert.deepEqual([...ref.granted].sort(), ["makes", "present"]);
			// Ada is present in Team only: Pi, above her (inert for her), named by its id.
			const { touchedAt, ...info } = shown(ref.info.value);
			assert.ok(touchedAt > 0);
			assert.deepEqual(info, {
				present: true,
				id: team,
				name: "Team",
				kind: "things.plain",
				parent: pi,
				app: null,
				view: null,
				showsThings: true,
				showsPeople: true,
				attention: "none",
				summary: null,
			});
			assert.equal(ref.linkThing, undefined);
		});
		await holding(leo.principal, team, async (ref) => {
			assert.deepEqual(ref.info.value.parent, pi);
		});
		await holding(leo.principal, pi, async (ref) => assert.equal(ref.info.value.parent, null));
		const dana = {
			kind: "person",
			id: await store.createPerson({ name: "Dana", madeBy: BY }, context),
			name: "Dana",
		} as const;
		await refused(
			holding(dana, team, async () => null),
			"forbidden",
			"notGiven",
		);
	});

	it("grants each workspace tick's methods, live on the same hold", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		await holding(ada.principal, team, async (ref, ctx) => {
			await give(team, ada.party, ["link", "hide", "rename"]);
			await until(ref.state, () => ref.setView !== undefined, within("the ticks", ctx));
			assert.deepEqual(
				[ref.linkThing, ref.unlinkThing, ref.hideThing, ref.setShowsThings, ref.renameThing].every(
					(m) => m !== undefined,
				),
				true,
			);
			await give(team, ada.party, ["hide"], false);
			await until(ref.state, () => ref.hideThing === undefined, within("Hide withheld", ctx));
			assert.ok(ref.linkThing !== undefined && ref.setShowsThings === undefined);
		});
	});

	it("gives workspace ticks and Make ticks where they are written only: they never come down (item 88)", async () => {
		const team = await plain(pi, "Team");
		const sub = await plain(team, "Sub");
		const ada = await person("Ada", team);
		await give(team, ada.party, ["link", "@make:*"]);
		await holding(ada.principal, team, async (ref, ctx) => {
			await until(ref.state, () => ref.makeThing !== undefined && ref.linkThing !== undefined, within("Team", ctx));
		});
		await holding(ada.principal, sub, async (ref) => {
			assert.equal(ref.info.value.name, "Sub");
			assert.deepEqual(ref.makes!.value, []);
			assert.ok(ref.makeThing === undefined && ref.linkThing === undefined);
		});
	});
});

describe("a workspace's own answer", () => {
	it("counts only the rows written on the workspace itself, never a thing's linked there (one read brings both)", async () => {
		// A kind with a tick named as a workspace tick: its rows on a thing in Team are the thing's, not Team's.
		const Renamer = defineThing("test.renamer", {
			version: 1,
			makers: "anyone",
			ticks: { rename: { label: { namespace: "test", key: "rename", params: [] } } },
		});
		await w.close(context);
		w = await world(context, [
			{ name: "test-renamer", facet: defineFacet((host) => thingServer(host, Renamer, { implement: () => ({}) })) },
		]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const caller = `person:${ada.party.kind === "person" ? ada.party.person : ""}`;
		const own = async () => (await store.answerOf({ workspace: team, thing: team, caller }, context))!.ticks;
		const before = await own();
		const named = await store.make({ kind: Renamer.name, name: "n", workspace: team, input: {}, by: BY }, context);
		await store.setTicks(
			{ source: BY, ticks: [{ workspace: team, thing: named, party: ada.party, tick: "rename", gives: true }] },
			context,
		);
		assert.deepEqual((await store.answerOf({ workspace: team, thing: named, caller }, context))?.ticks, ["rename"]);
		assert.deepEqual(await own(), before);
		assert.ok(!before.includes("rename"));
	});
});

describe("linking", () => {
	it("checks both ends: Link here, and Link where the thing comes from above with the caller let in there", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", pi);
		const thing = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		await give(team, ada.party, ["link"]);
		await holding(ada.principal, team, async (ref, ctx) => {
			// No Link in Pi, where the plan comes from.
			await refused(ref.linkThing!({ thing }, ctx), "invalid", "mayNotLink");
			await give(pi, ada.party, ["link"]);
			await ref.linkThing!({ thing }, ctx);
		});
		assert.ok(w.rows("links").some((row) => row.workspace === team && row.thing === thing));
	});

	it("refuses a thing available from above when the caller's Link is only where it is linked in a sibling", async () => {
		const team = await plain(pi, "Team");
		const club = await plain(pi, "Club");
		const ada = await person("Ada", pi);
		await give(team, ada.party, ["link"]);
		await give(club, ada.party, ["link"]);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		await store.link({ workspace: club, thing: plan }, context);
		await holding(ada.principal, team, async (ref, ctx) => {
			// It comes to Team from Pi, where Ada has no Link; her Link in Club, a sibling, counts for nothing
			// (decision 178).
			await refused(ref.linkThing!({ thing: plan }, ctx), "invalid", "mayNotLink");
		});
	});

	it("refuses a thing whose Link the caller has only where it passes through above, not where it is linked", async () => {
		const team = await plain(pi, "Team");
		const inner = await plain(team, "Inner");
		const ada = await person("Ada", pi);
		await give(team, ada.party, ["link"]);
		await give(inner, ada.party, ["link"]);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		await holding(ada.principal, inner, async (ref, ctx) => {
			// The plan is linked in Pi, where Ada has no Link; it only comes down through Team.
			await refused(ref.linkThing!({ thing: plan }, ctx), "invalid", "mayNotLink");
		});
	});

	it("refuses a thing hidden between where it comes from and here, and one from a sibling (not from above)", async () => {
		const team = await plain(pi, "Team");
		const inner = await plain(team, "Inner");
		const club = await plain(pi, "Club");
		const ada = await person("Ada", pi);
		for (const at of [pi, inner, club]) await give(at, ada.party, ["link"]);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		const sketch = await store.make(
			{ kind: Board.name, name: "Sketch", workspace: club, input: {}, by: BY },
			context,
		);
		await store.setSwitch({ workspace: team, item: { kind: "thing", thing: plan }, shown: false }, context);
		await holding(ada.principal, inner, async (ref, ctx) => {
			await refused(ref.linkThing!({ thing: plan }, ctx), "invalid", "mayNotLink");
			await refused(ref.linkThing!({ thing: sketch }, ctx), "invalid", "mayNotLink");
		});
	});
});

describe("what linking costs", () => {
	it("reads, for its check, the link of each workspace above only, not the thing's links elsewhere (cost audit)", async (t) => {
		// A plan made in Pi and linked in 60 other workspaces; Ada, with Link in Pi and Team, links it into Team.
		const team = await plain(pi, "Team");
		const ada = await person("Ada", pi);
		await give(pi, ada.party, ["link"]);
		await give(team, ada.party, ["link"]);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		for (let i = 0; i < 60; i++)
			await store.link({ workspace: await plain(pi, `elsewhere ${i}`), thing: plan }, context);
		// The check runs in the link's commit step over the store's links cache (its step view reads the cache's own
		// indexes): every read of where the plan is linked, counted there, from the hold's attach on.
		let everyLink = 0;
		let counting = false;
		const attach = TheWorld.prototype.attach;
		t.mock.method(TheWorld.prototype, "attach", function (this: TheWorld, ...args: Parameters<typeof attach>) {
			if (!counting) {
				counting = true;
				const index = this.c.links.index.bind(this.c.links);
				t.mock.method(this.c.links, "index", (name: "here" | "byThing") => {
					if (name === "byThing") everyLink++;
					return index(name);
				});
			}
			return attach.apply(this, args);
		});
		await holding(ada.principal, team, async (ref, ctx) => {
			await until(ref.state, () => ref.linkThing !== undefined, within("Link in Team", ctx));
			await ref.linkThing!({ thing: plan }, ctx);
			// Pi's link of the plan by key: none of the 61 links read as a set.
			assert.equal(everyLink, 0);
		});
	});
});

describe("unlinking, hiding, renaming", () => {
	it("unlinks a link (the last deletes the thing); removes a workspace right below by `removeWorkspace`", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", pi);
		await give(pi, ada.party, ["link", "hide", "rename"]);
		const thing = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		await holding(ada.principal, pi, async (ref, ctx) => {
			await ref.unlinkThing!({ thing }, ctx);
			assert.deepEqual((await store.things.one.page({ thing }, 1, context)).items, []);
			await refused(ref.removeWorkspace!({ workspace: thing }, ctx), "invalid", "notWorkspaceBelow");
			await ref.removeWorkspace!({ workspace: team }, ctx);
			await refused(ref.unlinkThing!({ thing: "nowhere" }, ctx), "invalid", "notLinkedHere");
		});
		await eventually(
			async () => (await store.workspaces.one.page({ workspace: team }, 1, context)).items.length,
			(count) => count === 0,
		);
	});

	it("hides only what comes from above; renames and sets the view of a thing linked here, and of a live workspace right below by its own methods", async () => {
		const team = await plain(pi, "Team");
		const inner = await plain(team, "Inner");
		const ada = await person("Ada", pi);
		await give(team, ada.party, ["hide", "rename"]);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		const own = await store.make({ kind: Board.name, name: "Own", workspace: team, input: {}, by: BY }, context);
		await holding(ada.principal, team, async (ref, ctx) => {
			await ref.hideThing!({ thing: plan, shown: false }, ctx);
			await refused(ref.hideThing!({ thing: own, shown: false }, ctx), "invalid", "fromAboveOnly");
			await ref.setShowsThings!({ shown: false }, ctx);
			await ref.renameThing!({ thing: own, name: "Mine" }, ctx);
			await ref.renameWorkspace!({ workspace: inner, name: "Inside" }, ctx);
			await ref.setView!({ thing: own, view: "test.board.full" }, ctx);
			await refused(ref.renameThing!({ thing: plan, name: "x" }, ctx), "invalid", "notLinkedHere");
			await refused(ref.setView!({ thing: plan, view: "" }, ctx), "invalid", "notLinkedHere");
			// A workspace's own methods take a live workspace right below only: not a thing, not one deeper.
			await refused(ref.renameWorkspace!({ workspace: own, name: "x" }, ctx), "invalid", "notWorkspaceBelow");
			await refused(ref.renameWorkspace!({ workspace: team, name: "x" }, ctx), "invalid", "notWorkspaceBelow");
			await refused(ref.setWorkspaceView!({ workspace: own, view: "" }, ctx), "invalid", "notWorkspaceBelow");
		});
		const names = Object.fromEntries(w.rows("things").map((row) => [String(row.thing), [row.name, row.view]]));
		// A workspace's name is its line's (a workspace is no thing).
		const lines = Object.fromEntries(w.rows("workspaces").map((row) => [String(row.workspace), row.name]));
		assert.deepEqual([names[own], lines[inner]], [["Mine", "test.board.full"], "Inside"]);
		const [line] = (await store.workspaces.one.page({ workspace: team }, 1, context)).items;
		assert.equal(line?.showsThings, false);
	});

	it("Opens with: a workspace's view, set on its parent, reaches its holders' `info.view`; `\"\"` clears it to null", async () => {
		const team = await plain(pi, "Team");
		const inner = await plain(team, "Inner");
		const ada = await person("Ada", team);
		await give(team, ada.party, ["rename"]);
		await holding(ada.principal, inner, async (held, ctx) => {
			assert.equal(shown(held.info.value).view, null, "none at first");
			await holding(ada.principal, team, async (parent, inside) => {
				await parent.setWorkspaceView!({ workspace: inner, view: "test.area.full" }, inside);
			});
			await until(held.info, (info) => shown(info).view === "test.area.full", within("the view", ctx));
			await holding(ada.principal, team, async (parent, inside) => {
				await parent.setWorkspaceView!({ workspace: inner, view: "" }, inside);
			});
			await until(held.info, (info) => shown(info).view === null, within("cleared", ctx));
		});
	});

	it("refuses renaming or setting the view of an archived workspace right below, as for none (archived is unreadable)", async () => {
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const ada = await person("Ada", pi);
		await give(team, ada.party, ["rename", "link"]);
		await store.setArchived({ parent: team, thing: kids, archived: true }, context);
		await holding(ada.principal, team, async (ref, ctx) => {
			await refused(ref.renameWorkspace!({ workspace: kids, name: "x" }, ctx), "invalid", "notWorkspaceBelow");
			await refused(ref.setWorkspaceView!({ workspace: kids, view: "" }, ctx), "invalid", "notWorkspaceBelow");
		});
		assert.deepEqual(
			w
				.rows("workspaces")
				.filter((row) => row.workspace === kids)
				.map((row) => row.name),
			["Kids"],
		);
	});

	// Astra, round 9: the same refusal for an id of no workspace, so the two can't be told apart.
	it("refuses renaming or setting the view of no workspace with the same refusal as an archived one", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", pi);
		await give(team, ada.party, ["rename"]);
		await holding(ada.principal, team, async (ref, ctx) => {
			await refused(ref.renameWorkspace!({ workspace: "absent", name: "x" }, ctx), "invalid", "notWorkspaceBelow");
			await refused(ref.setWorkspaceView!({ workspace: "absent", view: "" }, ctx), "invalid", "notWorkspaceBelow");
		});
	});

	it("a rename of the workspace reaches its holders' `info`", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		await holding(ada.principal, team, async (ref, ctx) => {
			await store.rename({ thing: team, name: "Team B" }, context);
			await until(ref.info, (info) => info.name === "Team B", within("the new name", ctx));
		});
	});
});

describe("admission's decisions", () => {
	it("an answer's decision goes with the answer", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const caller = `person:${ada.party.kind === "person" ? ada.party.person : ""}`;
		const gone = await holding(ada.principal, team, async (ref, ctx) => {
			const gives = await w.host.get(Gives, { workspace: team, caller }, context);
			const answer = new WeakRef(gives.answers.value[team]!);
			gives.release();
			// A new answer on Team's own thing replaces it: the old one, and its decision, are no one's any more.
			await give(team, ada.party, ["hide"]);
			await until(ref.state, () => ref.hideThing !== undefined, within("Hide", ctx));
			return answer;
		});
		assert.ok(await collected([gone]));
	});
});

describe("the people calls (Manage people)", () => {
	it("records what a person does for others by hand as `manual`, which removing them can't reach (Mario)", async () => {
		const family = await plain(pi, "Family");
		const school = await plain(pi, "School");
		const wife = await person("Wife", family);
		// The kid shares School with her: the picker offers them to her.
		const kid = await person("Kid", school);
		await store.putParty({ workspace: school, party: wife.party, source: BY }, context);
		await give(family, wife.party, ["managePeople"]);
		await holding(wife.principal, family, async (ref, ctx) => {
			await until(ref.state, () => ref.putIn !== undefined, within("Manage people", ctx));
			await ref.putIn!({ party: kid.party }, ctx);
			const group = await ref.makeGroup!({ name: "Kids" }, ctx);
			const rows = (await store.workspaceMembers.here.page({ workspace: family }, 10, context)).items;
			const kidKey = partyKey(kid.party);
			assert.deepEqual(rows.find(({ party }) => partyKey(party) === kidKey)?.source, { kind: "manual" });
			assert.deepEqual(rows.find(({ party }) => party.kind === "group" && party.group === group)?.source, {
				kind: "manual",
			});
		});
	});

	it("put in, take out, hide and the default for people; a group made here is managed here and put in here", async () => {
		const family = await plain(pi, "Family");
		const club = await plain(pi, "Club");
		const ann = await person("Ann", family);
		const leo = await person("Leo", club);
		await person("Kim", club);
		await give(club, ann.party, ["managePeople"]);
		await store.putParty({ workspace: club, party: ann.party, source: BY }, context);
		await holding(ann.principal, family, async (ref, ctx) => {
			assert.equal(ref.putIn, undefined);
			await give(family, ann.party, ["managePeople"]);
			await until(ref.state, () => ref.putIn !== undefined, within("Manage people", ctx));
			// Leo is offered to Ann: present in Club, where she is present too (whom the picker offers: picker.test.ts).
			await ref.putIn!({ party: leo.party }, ctx);
			await ref.takeOut!({ party: leo.party }, ctx);
			await ref.setShowsPeople!({ shown: false }, ctx);
			const group = await ref.makeGroup!({ name: "Kids" }, ctx);
			const [row] = (await store.groups.one.page({ group }, 1, context)).items;
			assert.deepEqual(row?.managedBy, { kind: "workspace", workspace: family });
			assert.ok(
				(await store.workspaceMembers.here.page({ workspace: family }, 10, context)).items.some(
					({ party }) => party.kind === "group" && party.group === group,
				),
			);
		});
		const inner = await plain(family, "Inner");
		await give(inner, ann.party, ["managePeople"]);
		await holding(ann.principal, inner, async (ref, ctx) => {
			await ref.hideParty!({ party: ann.party, shown: true }, ctx);
		});
		const [line] = (await store.workspaces.one.page({ workspace: family }, 1, context)).items;
		assert.equal(line?.showsPeople, false);
	});
});

describe("setting a cell (`setTick`, Manage ticks)", () => {
	it("is given by Manage ticks only, and writes the cell's manual row on a thing here, from above or the workspace", async () => {
		const family = await plain(pi, "Family");
		const shop = await plain(family, "Weekly shop");
		const anna = await person("Anna", family);
		const leo = await person("Leo", family);
		const groceries = await store.make(
			{ kind: Board.name, name: "Groceries", workspace: family, input: {}, by: BY },
			context,
		);
		await holding(anna.principal, family, async (ref) => {
			assert.equal(ref.setTick, undefined, "no Manage ticks: no setTick");
		});
		await give(family, anna.party, ["manageTicks"]);
		await give(shop, anna.party, ["manageTicks"]);
		await holding(anna.principal, family, async (ref, ctx) => {
			await until(ref.state, () => ref.setTick !== undefined, within("Manage ticks", ctx));
			await ref.setTick!({ thing: groceries, party: leo.party, tick: "draw", value: "withheld" }, ctx);
			await ref.setTick!({ thing: family, party: leo.party, tick: "link", value: "given" }, ctx);
		});
		await holding(anna.principal, shop, async (ref, ctx) => {
			await until(ref.state, () => ref.setTick !== undefined, within("Manage ticks below", ctx));
			await assert.rejects(
				ref.setTick!({ thing: groceries, party: leo.party, tick: "draw", value: "given" }, ctx),
				/not linked in/,
				"below the link only withholding",
			);
			await ref.setTick!({ thing: groceries, party: { kind: "agents" }, tick: "draw", value: "withheld" }, ctx);
		});
		const manual = w.rows("ticks").filter((row) => row.sourceKey === "manual");
		assert.deepEqual(
			manual.map((row) => `${row.workspace === family ? "family" : "shop"}:${row.tick}:${row.gives}`).sort(),
			["family:draw:0", "family:link:1", "shop:draw:0"],
		);
		await holding(anna.principal, family, async (ref, ctx) => {
			await until(ref.state, () => ref.setTick !== undefined, within("Manage ticks", ctx));
			await ref.setTick!({ thing: groceries, party: leo.party, tick: "draw", value: "none" }, ctx);
		});
		assert.equal(w.rows("ticks").filter((row) => row.sourceKey === "manual").length, 2);
	});

	it("refuses a thing that is not here (hidden here, or linked elsewhere only), checked in the write's operation", async () => {
		const family = await plain(pi, "Family");
		const shop = await plain(family, "Weekly shop");
		const club = await plain(pi, "Club");
		const anna = await person("Anna", shop);
		const groceries = await store.make(
			{ kind: Board.name, name: "Groceries", workspace: family, input: {}, by: BY },
			context,
		);
		const elsewhere = await store.make(
			{ kind: Board.name, name: "Club board", workspace: club, input: {}, by: BY },
			context,
		);
		await store.setSwitch({ workspace: shop, item: { kind: "thing", thing: groceries }, shown: false }, context);
		await give(shop, anna.party, ["manageTicks"]);
		await holding(anna.principal, shop, async (ref, ctx) => {
			await until(ref.state, () => ref.setTick !== undefined, within("Manage ticks", ctx));
			for (const thing of [groceries, elsewhere]) {
				await assert.rejects(
					ref.setTick!({ thing, party: anna.party, tick: "draw", value: "withheld" }, ctx),
					/not available in/,
				);
			}
		});
		assert.equal(w.rows("ticks").filter((row) => row.sourceKey === "manual").length, 0);
	});
});

describe("moving a thing (`moveThing`, one commit)", () => {
	/** Team and Club under Pi, the plan linked in Team, Ada present in Pi with Link in both. */
	async function moving() {
		const team = await plain(pi, "Team");
		const club = await plain(pi, "Club");
		const ada = await person("Ada", pi);
		await give(team, ada.party, ["link"]);
		await give(club, ada.party, ["link"]);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: team, input: {}, by: BY }, context);
		await store.setTicks(
			{ source: BY, ticks: [{ workspace: team, thing: plan, party: ada.party, tick: "draw", gives: true }] },
			context,
		);
		return { team, club, ada, plan };
	}

	it("moves the link and its tick rows' place: the link at `from` goes with its rows, the defaults come here, no `deleted`", async () => {
		const { team, club, ada, plan } = await moving();
		HOOKS.length = 0;
		await holding(ada.principal, club, (ref, ctx) => ref.moveThing!({ thing: plan, from: team }, ctx));
		const links = w.rows("links").filter((row) => row.thing === plan);
		assert.deepEqual(
			links.map((row) => row.workspace),
			[club],
		);
		const ticks = w.rows("ticks").filter((row) => row.thing === plan);
		assert.ok(ticks.every((row) => row.workspace === club) && ticks.length > 0);
		assert.equal((await store.things.one.page({ thing: plan }, 1, context)).items[0]?.linkCount, 1);
		assert.deepEqual(HOOKS, []);
	});

	it("writes the kind's default ticks here but those `without` names, and nothing else", async () => {
		const { team, club, ada, plan } = await moving();
		await holding(ada.principal, club, (ref, ctx) =>
			ref.moveThing!({ thing: plan, from: team, without: { agents: "all" } }, ctx),
		);
		assert.deepEqual(
			w
				.rows("ticks")
				.filter((row) => row.thing === plan)
				.map((row) => `${row.workspace === club ? "club" : "elsewhere"} ${row.party} ${row.tick}`),
			[`club ${JSON.stringify({ kind: "everyone" })} read`],
		);
	});

	it("checks each end in the commit: Link here, Link at `from`, let in at `from`, not linked here, no workspace", async () => {
		const { team, club, ada, plan } = await moving();
		await holding(ada.principal, club, async (ref, ctx) => {
			await give(team, ada.party, ["link"], false);
			await refused(ref.moveThing!({ thing: plan, from: team }, ctx), "invalid", "mayNotMove");
			await give(team, ada.party, ["link"]);
			// Not let in on the plan at Team: every tick on it withheld from Ada there.
			await store.setTicks(
				{
					source: BY,
					ticks: ["read", "draw"].map((tick) => ({
						workspace: team,
						thing: plan,
						party: ada.party,
						tick,
						gives: false,
					})),
				},
				context,
			);
			await refused(ref.moveThing!({ thing: plan, from: team }, ctx), "invalid", "mayNotMove");
			await store.setTicks(
				{
					source: BY,
					ticks: ["read", "draw"].map((tick) => ({ workspace: team, thing: plan, party: ada.party, tick })),
				},
				context,
			);
			await store.link({ workspace: club, thing: plan }, context);
			await refused(ref.moveThing!({ thing: plan, from: team }, ctx), "invalid");
		});
		// Link lost here: the method goes with it.
		await holding(ada.principal, club, async (ref, ctx) => {
			await give(club, ada.party, ["link"], false);
			await until(ref.state, () => ref.moveThing === undefined, within("Link withheld", ctx));
		});
	});

	it("refuses a thing hidden on its way down from `from`, and a second nearest-stacking thing here", async () => {
		const team = await plain(pi, "Team");
		const inner = await plain(team, "Inner");
		const ada = await person("Ada", pi);
		for (const at of [pi, inner]) await give(at, ada.party, ["link"]);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		await store.setSwitch({ workspace: team, item: { kind: "thing", thing: plan }, shown: false }, context);
		// One in a sibling (a sideways move: no way down to hide it on), one here already.
		const club = await plain(pi, "Club");
		await give(club, ada.party, ["link"]);
		const defaults = [
			await store.make({ kind: Defaults.name, name: "d", workspace: club, input: {}, by: BY }, context),
			await store.make({ kind: Defaults.name, name: "d", workspace: inner, input: {}, by: BY }, context),
		];
		await holding(ada.principal, inner, async (ref, ctx) => {
			await refused(ref.moveThing!({ thing: plan, from: pi }, ctx), "invalid", "mayNotMove");
			await refused(ref.moveThing!({ thing: defaults[0]!, from: club }, ctx), "invalid", "oneHere");
		});
		assert.deepEqual(
			w
				.rows("links")
				.filter((row) => row.thing === plan)
				.map((row) => row.workspace),
			[pi],
		);
	});

	it("is atomic: a failure between its two writes leaves the thing where it was", async (t) => {
		const { team, club, ada, plan } = await moving();
		const failing = t.mock.method(TickWrites.prototype, "defaults", () => {
			throw new Error("the defaults could not be written");
		});
		await holding(ada.principal, club, async (ref, ctx) => {
			await assert.rejects(ref.moveThing!({ thing: plan, from: team }, ctx));
		});
		failing.mock.restore();
		assert.deepEqual(
			w
				.rows("links")
				.filter((row) => row.thing === plan)
				.map((row) => row.workspace),
			[team],
		);
		assert.ok(w.rows("ticks").some((row) => row.thing === plan && row.workspace === team));
	});
});

describe("unlinking with what the person confirmed (`expect`)", () => {
	it("answers removed or deleted; Remove on what became the last link is refused, Delete with another link removes", async () => {
		const team = await plain(pi, "Team");
		const club = await plain(pi, "Club");
		const ada = await person("Ada", pi);
		for (const at of [pi, team, club]) await give(at, ada.party, ["link"]);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: team, input: {}, by: BY }, context);
		await store.link({ workspace: club, thing: plan }, context);
		await holding(ada.principal, team, async (ref, ctx) => {
			// Remove was confirmed while Club still linked it; Club's link goes meanwhile.
			await store.unlink({ workspace: club, thing: plan }, context);
			await refused(ref.unlinkThing!({ thing: plan, expect: "remove" }, ctx), "invalid", "lastLink");
			await store.link({ workspace: club, thing: plan }, context);
			// Delete was confirmed; a link appeared meanwhile: only this one goes.
			assert.deepEqual(await ref.unlinkThing!({ thing: plan, expect: "delete" }, ctx), { kind: "removed" });
		});
		await holding(ada.principal, club, async (ref, ctx) => {
			assert.deepEqual(await ref.unlinkThing!({ thing: plan }, ctx), { kind: "deleted" });
		});
	});
});

describe("archiving a workspace right below (`archiveWorkspace`, Link in the parent)", () => {
	it("is given by the parent's Link only (no tick of its own), for people and agents alike, and the owner", async () => {
		assert.ok(
			ticksOf(Workspace)
				.find(({ name }) => name === "link")
				?.gives.includes("archiveWorkspace"),
		);
		assert.ok(!ticksOf(Workspace).some(({ name }) => name === "archive"));
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const ada = await person("Ada", team);
		await holding(ada.principal, team, async (ref, ctx) => {
			assert.equal(ref.archiveWorkspace, undefined);
			await give(team, ada.party, ["link"]);
			await until(ref.state, () => ref.archiveWorkspace !== undefined, within("Link", ctx));
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: kids, archived: true }, ctx), { archived: true });
			// Archived again, nothing to do: its value stays.
			const at = (await store.workspaces.one.page({ workspace: kids }, 1, context)).items[0]!.archivedAt;
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: kids, archived: true }, ctx), { archived: true });
			assert.equal((await store.workspaces.one.page({ workspace: kids }, 1, context)).items[0]!.archivedAt, at);
			await give(team, ada.party, ["link"], false);
			await until(ref.state, () => ref.archiveWorkspace === undefined, within("Link withheld", ctx));
		});
		// Checked again in the commit (Link withheld while a call was on its way): refused, nothing written.
		const caller = { kind: "person", person: ada.party.kind === "person" ? ada.party.person : "" } as const;
		await refused(store.setArchived({ parent: team, thing: kids, archived: false, caller }, context));
		assert.equal((await store.workspaces.one.page({ workspace: kids }, 1, context)).items[0]!.archivedAt > 0, true);
		const agent = { kind: "worker", session: "s1" } as const;
		await store.putParty({ workspace: team, party: { kind: "agent", session: "s1" }, source: BY }, context);
		await holding(agent, team, async (ref) => assert.equal(ref.archiveWorkspace, undefined));
		await give(team, { kind: "agent", session: "s1" }, ["link"]);
		await holding(agent, team, async (ref, ctx) => {
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: kids, archived: false }, ctx), { archived: false });
			// Restored again, nothing to do.
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: kids, archived: false }, ctx), { archived: false });
		});
		const owner = { kind: "person", id: (await store.machineOwner({}, context)).person, name: "Ann" } as const;
		await holding(owner, team, async (ref, ctx) => {
			assert.deepEqual(await ref.archiveWorkspace!({ workspace: kids, archived: true }, ctx), { archived: true });
		});
	});

	it("refuses what is no workspace right below: a thing linked here, a grandchild, an unknown id; and checks in the commit", async () => {
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const inner = await plain(kids, "Inner");
		const owner = { kind: "person", id: (await store.machineOwner({}, context)).person, name: "Ann" } as const;
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: team, input: {}, by: BY }, context);
		await holding(owner, team, async (ref, ctx) => {
			for (const thing of [plan, inner, "nowhere"]) {
				await refused(
					ref.archiveWorkspace!({ workspace: thing, archived: true }, ctx),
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
		const owner = { kind: "person", id: (await store.machineOwner({}, context)).person, name: "Ann" } as const;
		await store.setArchived({ parent: team, thing: kids, archived: true }, context);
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
				ref.archiveWorkspace!({ workspace: "nowhere", archived: false }, ctx),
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

	it("races: a removal or an unlink before it refuses it, after it goes as usual; a make in the child is refused", async () => {
		const team = await plain(pi, "Team");
		const owner = { kind: "person", id: (await store.machineOwner({}, context)).person, name: "Ann" } as const;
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
			assert.ok(!w.rows("links").some((row) => row.workspace === kids));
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
			store.setArchived({ parent: team, thing: kids, archived: true }, context),
			"invalid",
			"stillMaking",
		);
		gate.resolve();
		MADE.madeGate = undefined;
		await until(store.madePending, (pending) => pending.length === 0, within("made", context));
		assert.deepEqual(await store.setArchived({ parent: team, thing: kids, archived: true }, context), {
			archived: true,
		});
	});

	it("waits for a `made` running in the subtree also when the thing it made is linked live elsewhere (Astra, round 8)", async () => {
		const team = await plain(pi, "Team");
		const a = await plain(team, "A");
		const b = await plain(team, "B");
		const gate = Promise.withResolvers<void>();
		MADE.madeGate = gate.promise;
		const calls = MADE.calls;
		try {
			const shared = await store.make(
				{ kind: Seeded.name, name: "Shared", workspace: a, input: {}, by: BY },
				context,
			);
			await eventually(
				() => MADE.calls,
				(n) => n === calls + 1,
			);
			// Its link at B keeps the thing live; its hook still runs in A.
			await store.link({ workspace: b, thing: shared }, context);
			await refused(
				store.setArchived({ parent: team, thing: a, archived: true }, context),
				"invalid",
				"stillMaking",
			);
		} finally {
			gate.resolve();
			MADE.madeGate = undefined;
		}
		await until(store.madePending, (pending) => pending.length === 0, within("made", context));
		assert.deepEqual(await store.setArchived({ parent: team, thing: a, archived: true }, context), {
			archived: true,
		});
	});

	it("makes it unreadable until restored: holders at and below it, of the workspaces and their things, denied as if it were none; restored, the same holds let in again", async () => {
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const inner = await plain(kids, "Inner");
		const ada = await person("Ada", team);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: inner, input: {}, by: BY }, context);
		await give(team, ada.party, ["link"]);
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
		await store.setArchived({ parent: team, thing: kids, archived: true }, context);
		const things = await w.host.get(Things, {}, context);
		const loads = w.count("things.world.computes");
		const answer = await things.archivedOf({ workspaces: [kids, inner, club, "nowhere"] }, context);
		assert.deepEqual(
			answer.sort((a, b) => (a.workspace < b.workspace ? -1 : 1)),
			[
				{ workspace: kids, archived: true },
				{ workspace: inner, archived: true },
				{ workspace: club, archived: false },
			].sort((a, b) => (a.workspace < b.workspace ? -1 : 1)),
		);
		// Never through the World.
		assert.equal(w.count("things.world.computes"), loads);
	});

	it("`Things.archivedOf` leaves out a workspace below a removed one (cut, not swept yet)", async (t) => {
		const team = await plain(pi, "Team");
		const kids = await plain(team, "Kids");
		const inner = await plain(kids, "Inner");
		await store.setArchived({ parent: pi, thing: team, archived: true }, context);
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

describe("`info`'s defaults and app", () => {
	it("shows whether things and people from above show here, live as they are set", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const session = await store.makeWorkspace(
			{ kind: TestSession.name, name: "S", workspace: team, input: {}, by: BY },
			context,
		);
		await holding(ada.principal, team, async (ref, ctx) => {
			assert.deepEqual([shown(ref.info.value).showsThings, shown(ref.info.value).showsPeople], [true, true]);
			await store.setDefaults({ workspace: team, showsThings: false, showsPeople: false }, context);
			await until(
				ref.info,
				(info) => !shown(info).showsThings && !shown(info).showsPeople,
				within("the defaults", ctx),
			);
		});
		// A workspace kind's `making` (here the session's) sets where things from above start.
		await store.putParty({ workspace: session, party: ada.party, source: BY }, context);
		await holding(ada.principal, session, async (ref) => assert.equal(shown(ref.info.value).showsThings, false));
	});

	it("names the nearest app at or above, the highest workspace the caller is present in below it, the kinds between", async () => {
		const team = await plain(pi, "Team");
		const app = await store.makeWorkspace(
			{ kind: TestArea.name, name: "App", workspace: team, input: {}, by: BY },
			context,
		);
		const middle = await plain(app, "Middle");
		const nested = await store.makeWorkspace(
			{ kind: TestArea.name, name: "Nested", workspace: middle, input: {}, by: BY },
			context,
		);
		const below = await plain(nested, "Below");
		const leaf = await store.makeWorkspace(
			{ kind: TestLeaf.name, name: "Leaf", workspace: middle, input: {}, by: BY },
			context,
		);
		const owner = { kind: "person", id: (await store.machineOwner({}, context)).person, name: "Ann" } as const;
		const member = await person("Mia", app);
		const guest = await person("Gus", leaf);
		const between = await person("Ben", middle);
		const info = (principal: P4Principal, workspace: string) =>
			holding(principal, workspace, async (ref) => shown(ref.info.value).app);
		const atApp = { view: "test.app", kind: TestArea.name, workspace: app };
		assert.equal(await info(owner, team), null);
		assert.deepEqual(await info(owner, app), { ...atApp, highest: app, between: [] });
		assert.deepEqual(await info(owner, leaf), { ...atApp, highest: app, between: ["things.plain"] });
		assert.deepEqual(await info(member.principal, leaf), { ...atApp, highest: app, between: ["things.plain"] });
		// Present below the app's workspace only: the highest they are present in.
		assert.deepEqual(await info(between.principal, leaf), { ...atApp, highest: middle, between: ["things.plain"] });
		// A guest of the leaf only: the app's id (ids above aren't secret), the leaf as the highest.
		assert.deepEqual(await info(guest.principal, leaf), { ...atApp, highest: leaf, between: ["things.plain"] });
		// An app nested inside stops the outer one for itself and below.
		assert.deepEqual(await info(owner, below), {
			view: "test.app",
			kind: TestArea.name,
			workspace: nested,
			highest: nested,
			between: [],
		});
	});
	it("`info.app` follows the app's workspace kind going and coming back", async () => {
		await w.close(context);
		w = await world(context, [{ name: EXTRA_PLUGIN, facet: extraFacetOf(true) }]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const app = await store.makeWorkspace(
			{ kind: ExtraApp.name, name: "App", workspace: pi, input: {}, by: BY },
			context,
		);
		const inner = await plain(app, "Inner");
		const ada = await person("Ada", inner);
		await holding(ada.principal, inner, async (ref, ctx) => {
			const named = {
				view: "test.extra-view",
				kind: ExtraApp.name,
				workspace: app,
				highest: inner,
				between: [],
			};
			assert.deepEqual(shown(ref.info.value).app, named);
			await w.reload(EXTRA_PLUGIN, context, extraFacetOf(false));
			await until(ref.info, (info) => shown(info).app === null, within("gone", ctx));
			await w.reload(EXTRA_PLUGIN, context, extraFacetOf(true));
			await until(ref.info, (info) => shown(info).app?.workspace === app, within("back", ctx));
			assert.deepEqual(shown(ref.info.value).app, named);
		});
	});
});

describe("`makes` in the index", () => {
	it("is computed again only when what it reads changed: its rows, the caller's parties, the catalog", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		await give(team, ada.party, [makeTick(Board)]);
		await holding(ada.principal, team, async (ref, ctx) => {
			await until(ref.makes!, (makes) => makes.length === 1, within("Make", ctx));
			const computed = w.count("things.world.makes");
			// Commits that ask Team's views but change neither its own rows nor Ada's parties: no new computation.
			for (const name of ["a", "b", "c"]) {
				await store.make({ kind: Board.name, name, workspace: team, input: {}, by: BY }, context);
			}
			await store.setTicks(
				{
					source: BY,
					ticks: [{ workspace: pi, thing: pi, party: { kind: "everyone" }, tick: "hide", gives: true }],
				},
				context,
			);
			assert.equal(w.count("things.world.makes"), computed);
			await give(team, ada.party, [makeTick(Seeded)]);
			await until(ref.makes!, (makes) => makes.length === 2, within("Make for two", ctx));
			assert.ok(w.count("things.world.makes") > computed);
		});
	});

	it("follows a workspace kind registered and removed, asking the views once each way", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		await give(team, ada.party, [MAKE_ANY]);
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
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		await give(team, ada.party, [MAKE_ANY]);
		await holding(ada.principal, team, async (ref, ctx) => {
			await until(ref.makes!, (makes) => mayMake(makes, Extra), within("Extra", ctx));
			const asked = w.count("things.world.asks");
			// Reloaded with a new registration of `Extra` (a hook added), then removed: the reload's catalog says the same
			// (no view asked), the removal's not.
			const hooks = await w.host.registry(KindHooks, context);
			const before = hooks.value.get(Extra.name)?.value;
			await w.reload(EXTRA_PLUGIN, context, extraFacetOf(true, true));
			await until(hooks, (now) => now.get(Extra.name)?.value !== before, context);
			await w.reload(EXTRA_PLUGIN, context, extraFacetOf(false));
			await until(ref.makes!, (makes) => !mayMake(makes, Extra), within("removed", ctx));
			const once = w.count("things.world.asks") - asked;
			await w.reload(EXTRA_PLUGIN, context, extraFacetOf(true));
			await until(ref.makes!, (makes) => mayMake(makes, Extra), within("back", ctx));
			assert.ok(once > 0);
			assert.equal(w.count("things.world.asks") - asked, 2 * once);
		});
	});
});

// Workspace.children and inert ancestors (target §8): the children list, the inert holds, the paths they follow.

const level = (parent: string, name: string, kind = "things.plain") =>
	store.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, context);

/** A person put into each of `where`: their principal, party and id. */
async function member(name: string, ...where: readonly string[]) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	for (const at of where) await store.putParty({ workspace: at, party, source: BY }, context);
	const principal: P4Principal = { kind: "person", id, name };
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
	principal: P4Principal,
	at: string,
	fn: (held: ExpandedHold, ctx: Ctx<P4Principal>) => Promise<void>,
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
const childrenShow = (held: ExpandedHold, expected: readonly string[], ctx: Ctx<P4Principal>) =>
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
		await store.setDefaults({ workspace: secret, showsPeople: false }, context);
		await expanded(ann.principal, team, async (held, ctx) => {
			assert.deepEqual(childNames(held.children()), ["Apple", "zoo", "Äpfel"]);
			const row = held.children().find(({ id }) => id === apple)!;
			assert.equal(row.kind, "things.plain");
			assert.equal(row.presence.kind, "present");
			// Each change is in the list once its write answers: told in its commit.
			await store.rename({ thing: apple, name: "Banana" }, context);
			assert.deepEqual(childNames(held.children()), ["Banana", "zoo", "Äpfel"]);
			const made = await level(team, "Made");
			assert.deepEqual(childNames(held.children()), ["Banana", "Made", "zoo", "Äpfel"]);
			// Made private: Ann isn't present there any more, nor on a path below it; put in: she is.
			await store.setDefaults({ workspace: apple, showsPeople: false }, context);
			await childrenShow(held, ["Made", "zoo", "Äpfel"], ctx);
			await store.putParty({ workspace: secret, party: ann.party, source: BY }, context);
			await childrenShow(held, ["Made", "Secret", "zoo", "Äpfel"], ctx);
			await store.setArchived({ parent: team, thing: made, archived: true }, context);
			assert.deepEqual(childNames(held.children()), ["Secret", "zoo", "Äpfel"]);
			await store.setArchived({ parent: team, thing: made, archived: false }, context);
			assert.deepEqual(childNames(held.children()), ["Made", "Secret", "zoo", "Äpfel"]);
			await store.removeWorkspace({ workspace: made }, context);
			assert.deepEqual(childNames(held.children()), ["Secret", "zoo", "Äpfel"]);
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
				await store.setFacts({ row: kid, kind: "things.plain", touchedAt: 1234, attention: "working" }, context);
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

	it("tells the holder its own info: present with its row's facts, its parent an id, Pi's null", async () => {
		const team = await level(pi, "Team");
		const ann = await member("Ann", pi);
		await expanded(ann.principal, team, async (held, ctx) => {
			const info = held.info();
			assert.equal(info.present && info.parent, pi);
			await store.setFacts({ row: team, kind: "things.plain", touchedAt: 77, attention: "needs-you" }, context);
			await until(held.ref.info, (now) => now.present && now.touchedAt === 77, within("the facts", ctx));
			const now = held.info();
			assert.equal(now.present ? now.attention : undefined, "needs-you");
		});
		await expanded(ann.principal, pi, async (held) => assert.equal(held.info().parent, null));
	});

	it('holds Pi for `""` (`useWorkspace()`), its info Pi\'s real id', async () => {
		const team = await level(pi, "Team");
		const ann = await member("Ann", team);
		await expanded(ann.principal, "", async (held) => {
			assert.deepEqual([held.info().id, held.info().present], [pi, false]);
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
		// The whole lists' sources (things, people, the picker), the archived fold's, a Selection's view.
		const asker = viewer;
		const lists = await Promise.all([
			engine.attachList({ list: "things", workspace: team, asker, of: "", from: "" }, observer),
			engine.attachList({ list: "people", workspace: team, asker }, observer),
			engine.attachList({ list: "picker", workspace: team, asker, purpose: "people" }, observer),
		]);
		const { detach: archived } = (await engine.attachArchived({ workspace: team, person: ann.id }, observer))!;
		const { detach: selection } = (await engine.attachView(
			{ selection: "test.none", person: ann.id, scope: team, since: 0 },
			observer,
		))!;
		const detaches = [children, onPath, line, archived, selection, ...lists.map((list) => list!.detach)];
		for (const detach of detaches) detach();
		assert.deepEqual([engine.views.held().views, engine.held().paths, engine.held().views], [0, 0, 0]);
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
			assert.deepEqual(held.info(), { present: false, id: pi, name: "Pi", kind: "things.pi", parent: null });
			// Quiet is on no path of hers: not listed.
			assert.deepEqual(stands(held.children()), ["Coding:inert", "Family:inert"]);
			assert.equal(held.ref.makes, undefined);
			assert.equal(withTicks(held.ref, "make"), undefined);
			assert.equal(held.ref.makeWorkspace, undefined);
		});
		await expanded(kim.principal, coding, async (held) => {
			assert.deepEqual(held.info(), {
				present: false,
				id: coding,
				name: "Coding",
				kind: "things.plain",
				parent: pi,
			});
			assert.deepEqual(stands(held.children()), ["p3:inert"]);
		});
		await expanded(kim.principal, p3, async (held) => {
			const [row] = held.children();
			assert.equal(row?.id, deploy);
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
				[held.ref.setShowsPeople, held.ref.putIn, held.ref.renameWorkspace],
				[undefined, undefined, undefined],
			);
			assert.deepEqual([...held.ref.granted], []);
		});
		await refused(
			w.host.root(
				async (ctx) =>
					void (await ctx.get(ThingsList, { workspace: p3, of: "", from: "" }, { readyTimeout: 500 })).list.value,
				context,
				{
					principal: kim.principal,
				},
			),
			"forbidden",
		);
		// Off every path: the same refusal as a workspace that doesn't exist.
		assert.deepEqual(await refusalOf(kim.principal, quiet), await refusalOf(kim.principal, "no-such-workspace"));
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
					await store.removeParty({ workspace: deploy, party: kim.party }, context);
					// In that commit: Coding's hold denied, Pi's children without Coding; Family kept by Gran's chat.
					assert.equal(ref.state.value.kind, "failed");
					assert.deepEqual(stands(atPi.children()), ["Family:inert"]);
					assert.equal(atPi.info().present, false);
				},
				context,
				{ principal: kim.principal },
			);
			await store.removeParty({ workspace: gran, party: kim.party }, context);
			await until(atPi.ref.state, (state) => state.kind === "failed", within("Pi denied", ctx));
			assert.ok(p3 && family);
		});
	});

	it("holds a group member's and a session agent's path inert, as a person's", async () => {
		const { coding, p3, deploy } = await tree();
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: deploy, party: { kind: "group", group: crew }, source: BY }, context);
		const bo = await member("Bo");
		await store.addToGroup({ group: crew, person: bo.id, source: BY }, context);
		await expanded(bo.principal, coding, async (held) => assert.deepEqual(stands(held.children()), ["p3:inert"]));
		const agent = { kind: "worker", session: deploy } as const;
		await store.putParty({ workspace: deploy, party: { kind: "agent", session: deploy }, source: BY }, context);
		await expanded(agent, coding, async (held) => {
			assert.equal(held.info().present, false);
			assert.deepEqual(stands(held.children()), ["p3:inert"]);
		});
		await expanded(agent, p3, async (held) => assert.deepEqual(stands(held.children()), ["Deploy fix:present"]));
	});
});

describe("the paths to presence", () => {
	it("follow a put-in, a take-out, a group membership, a showsPeople switch and a removal", async () => {
		const team = await level(pi, "Team");
		const a = await level(team, "A");
		const b = await level(team, "B");
		const kim = await member("Kim");
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: team, party: kim.party, source: BY }, context);
		await store.setDefaults({ workspace: a, showsPeople: false }, context);
		await store.setDefaults({ workspace: b, showsPeople: false }, context);
		await store.removeParty({ workspace: team, party: kim.party }, context);
		await store.putParty({ workspace: a, party: kim.party, source: BY }, context);
		await expanded(kim.principal, team, async (held, ctx) => {
			assert.deepEqual(stands(held.children()), ["A:present"]);
			// A group membership: Crew is put in at B.
			await store.putParty({ workspace: b, party: { kind: "group", group: crew }, source: BY }, context);
			await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
			await childrenShow(held, ["A", "B"], ctx);
			await store.removeFromGroup({ group: crew, person: kim.id, source: BY }, context);
			await childrenShow(held, ["A"], ctx);
			// A switch: B shows people from above again, but Kim is present nowhere above it.
			await store.setDefaults({ workspace: b, showsPeople: true }, context);
			assert.deepEqual(childNames(held.children()), ["A"]);
			// Taken out at A: Team leaves her path; her hold of it is denied.
			await store.removeParty({ workspace: a, party: kim.party }, context);
			await until(held.ref.state, (state) => state.kind === "failed", within("Team denied", ctx));
		});
		// A removed workspace takes its paths with it.
		await store.putParty({ workspace: a, party: kim.party, source: BY }, context);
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
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" }, outside: false }, context);
		await store.setDefaults({ workspace: b, showsPeople: false }, context);
		await expanded(kim.principal, team, async (held, ctx) => {
			assert.deepEqual(childNames(held.children()), []);
			// Kim joins Crew first; only then is Crew put in, below B: B leads toward her presence.
			await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
			await store.putParty({ workspace: c, party: { kind: "group", group: crew }, source: BY }, context);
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
			const built = w.count("things.world.paths");
			// Someone else's put-in and a rename: her paths aren't built again.
			const bo = await member("Bo", team);
			await store.rename({ thing: team, name: "Crew" }, context);
			assert.equal(w.count("things.world.paths"), built);
			await store.putParty({ workspace: team, party: kim.party, source: BY }, context);
			assert.equal(w.count("things.world.paths"), built + 1);
			assert.ok(bo);
		});
	});
});

/** The refusal `principal` gets holding workspace `at`: its code and its message's key. */
async function refusalOf(principal: P4Principal, at: string): Promise<unknown> {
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
