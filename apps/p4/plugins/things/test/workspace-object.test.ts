// The `Workspace` object (`workspace-object.ts`, target §8, §14): everyone present is let in with zero workspace ticks
// and sees `info` (its name and family member, its parent named only where they are present, decision 96), nobody else;
// each workspace tick gives its methods (Link: `linkThing`/`unlinkThing`; Hide: `hideThing`/`setShowsThings`; Rename:
// `renameThing`/`setView`), live; `linkThing` checks both ends (Link here, and Link where the thing comes from above
// with the caller let in on it there) and refuses a thing hidden between; `unlinkThing` takes a link (its last deletes
// the thing) or removes a workspace right below; `hideThing` hides only what comes from above; `renameThing` and
// `setView` only what is linked here or a workspace right below, and a rename reaches the holder's `info`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { collected, eventually, within } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import { type Party, partyKey, type Source } from "../contract.ts";
import { Workspace } from "../workspace.ts";
import { refused } from "./kind-server.ts";
import { Board } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A plain workspace under `parent`. */
const plain = (parent: string, name: string) =>
	store.make(
		{ kind: "things.workspace", familyMember: "things.plain", workspace: parent, name, input: {}, by: BY },
		context,
	);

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

describe("who is let in", () => {
	it("lets in everyone present with zero ticks, showing `info`; the parent is named only where they are present", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", team);
		const leo = await person("Leo", pi);
		await holding(ada.principal, team, async (ref) => {
			assert.deepEqual([...ref.granted], []);
			// Ada is present in Team only: Pi is above, unnamed.
			assert.deepEqual(ref.info.value, {
				workspace: team,
				name: "Team",
				familyMember: "things.plain",
				parent: { kind: "aboveUnnamed" },
			});
			assert.equal(ref.linkThing, undefined);
		});
		await holding(leo.principal, team, async (ref) => {
			assert.deepEqual(ref.info.value.parent, { kind: "above", workspace: pi, name: "Pi" });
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
	it("reads, for its check, the link of each workspace above only, not the thing's links elsewhere (cost audit)", async () => {
		// A plan made in Pi and linked in 60 other workspaces; Ada, with Link in Pi and Team, links it into Team.
		const team = await plain(pi, "Team");
		const ada = await person("Ada", pi);
		await give(pi, ada.party, ["link"]);
		await give(team, ada.party, ["link"]);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		for (let i = 0; i < 60; i++)
			await store.link({ workspace: await plain(pi, `elsewhere ${i}`), thing: plan }, context);
		await holding(ada.principal, team, async (ref, ctx) => {
			await until(ref.state, () => ref.linkThing !== undefined, within("Link in Team", ctx));
			const rows = w.count("things.access.rows");
			await ref.linkThing!({ thing: plan }, ctx);
			const read = w.count("things.access.rows") - rows;
			// Team's line and Pi's link of the plan, then Team read again by the commit: none of the 60 other links.
			assert.ok(read <= 20, `linking read ${read} rows`);
		});
	});
});

describe("unlinking, hiding, renaming", () => {
	it("unlinks a link (the last deletes the thing) and removes a workspace right below", async () => {
		const team = await plain(pi, "Team");
		const ada = await person("Ada", pi);
		await give(pi, ada.party, ["link", "hide", "rename"]);
		const thing = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		await holding(ada.principal, pi, async (ref, ctx) => {
			await ref.unlinkThing!({ thing }, ctx);
			assert.deepEqual((await store.things.one.page({ thing }, 1, context)).items, []);
			await ref.unlinkThing!({ thing: team }, ctx);
			await refused(ref.unlinkThing!({ thing: "nowhere" }, ctx), "invalid", "notLinkedHere");
		});
		await eventually(
			async () => (await store.workspaces.one.page({ workspace: team }, 1, context)).items.length,
			(count) => count === 0,
		);
	});

	it("hides only what comes from above; renames and sets the view only of what is here or right below", async () => {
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
			await ref.renameThing!({ thing: inner, name: "Inside" }, ctx);
			await ref.setView!({ thing: own, view: "test.board.full" }, ctx);
			await refused(ref.renameThing!({ thing: plan, name: "x" }, ctx), "invalid", "notLinkedHere");
		});
		const names = Object.fromEntries(w.rows("things").map((row) => [String(row.thing), [row.name, row.view]]));
		assert.deepEqual([names[own], names[inner]?.[0]], [["Mine", "test.board.full"], "Inside"]);
		const [line] = (await store.workspaces.one.page({ workspace: team }, 1, context)).items;
		assert.equal(line?.showsThings, false);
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
			const offered = await ref.picker!({ query: "" }, ctx);
			assert.ok(offered.some(({ name }) => name === "Leo"));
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
