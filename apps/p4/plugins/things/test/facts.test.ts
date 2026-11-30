// The thing facts map and the patch rule (`facts.ts`, `access.ts`, D231 §3.1, §3.5), on the things plugin's host: one
// entry per thing a loaded workspace links, shared by every workspace that links it; a rename patched by one keyed
// read, no workspace read again, told to the `Gives` views that show the thing and to nothing else; `linkCount` right
// after a make, a link elsewhere, an unlink, the last unlink (the thing gone), a workspace's removal, and racing
// link/unlink pairs; access facts still read the touched workspace again whole (a grant, a switch, a member).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference, until } from "@earendil-works/p4/v1";
import { eventually, within } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { FactsMap } from "../facts.ts";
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

/** A board in `workspace`. */
const board = (workspace: string, name = "b") =>
	store.make({ kind: Board.name, name, workspace, input: {}, by: BY }, context);

/** `thing`'s link count on disk (`undefined`: gone). */
const linkCount = async (thing: string) => (await store.things.one.page({ thing }, 1, context)).items[0]?.linkCount;

/** How many links of `thing` are on disk. */
const links = (thing: string) => w.rows("links").filter((row) => row.thing === thing).length;

describe("the facts map alone", () => {
	it("shares one entry between workspaces, replaces it only when the facts differ, and drops it with its last workspace", () => {
		const facts = new FactsMap();
		const plan = { name: "Plan", familyMember: "test.board", linkCount: 2 };
		assert.deepEqual([...facts.adopt(new Map([["plan", plan]]))], []);
		const first = facts.get("plan");
		facts.adopt(new Map([["plan", { ...plan }]]));
		assert.equal(facts.get("plan"), first);
		assert.equal(facts.size, 1);
		assert.deepEqual([...facts.adopt(new Map([["plan", { ...plan, name: "Plan B" }]]))], ["plan"]);
		assert.equal(facts.get("plan")?.name, "Plan B");
		facts.release(["plan"]);
		assert.equal(facts.size, 1);
		facts.release(["plan"]);
		facts.release(["plan"]);
		assert.equal(facts.size, 0);
	});
});

describe("a rename (the patch rule)", () => {
	it("is one keyed read, no workspace read again, told only to the views that show the thing", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const [team, club] = [await plain(pi, "Team"), await plain(pi, "Club")];
		for (const at of [team, club])
			await store.putParty({ workspace: at, party: { kind: "person", person: ada }, source: BY }, context);
		const [plan, log] = [await board(team, "Plan"), await board(club, "Log")];
		await store.link({ workspace: club, thing: plan }, context);
		const views = [pi, team, club].map((workspace) =>
			w.host.hold(Gives, { workspace, caller: `person:${ada}` }, context),
		);
		for (const ref of views) await until(ref.state, (state) => state.kind === "live", within("live", context));
		const told = views.map(() => 0);
		const stops = await Promise.all(
			views.map(async (ref, i) => {
				const watch = await ref.answers.watch(context);
				watch.start(async (call) => void (call.kind === "value" && told[i]!++));
				return watch;
			}),
		);
		const [team0, club0] = [views[1]!.answers.value, views[2]!.answers.value];
		const [reads, asked] = [w.count("things.access.reads"), w.count("things.access.asked")];
		await store.rename({ thing: plan, name: "Plan B" }, context);
		// One keyed read of the thing's facts; neither workspace that links it read again; only the two views at the
		// workspaces linking it asked (Pi's not).
		assert.deepEqual([w.count("things.access.reads") - reads, w.count("things.access.asked") - asked], [1, 2]);
		await until(views[1]!.answers, (answers) => answers[plan]?.name === "Plan B", within("Team's view", context));
		await until(views[2]!.answers, (answers) => answers[plan]?.name === "Plan B", within("Club's view", context));
		// Pi's view shows nothing of it (Ada is not present in Pi): not told. Club's Log keeps its answer object.
		assert.deepEqual(told, [0, 1, 1]);
		assert.equal(views[2]!.answers.value[log], club0[log]);
		assert.notEqual(views[1]!.answers.value[plan], team0[plan]);
		for (const watch of stops) await watch.stop();
		for (const ref of views) ref.release();
	});

	it("leaves access facts to a whole read: a member put in reads its workspace again (5 reads)", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const team = await plain(pi, "Team");
		const gives = await w.host.get(Gives, { workspace: team, caller: `person:${ada}` }, context);
		const reads = w.count("things.access.reads");
		await store.putParty({ workspace: team, party: { kind: "person", person: ada }, source: BY }, context);
		assert.equal(w.count("things.access.reads") - reads, 5);
		gives.release();
	});
});

describe("`linkCount`", () => {
	it("is kept by a make, a link elsewhere, an unlink and the last unlink", async () => {
		const team = await plain(pi, "Team");
		const thing = await board(pi);
		assert.equal(await linkCount(thing), 1);
		await store.link({ workspace: team, thing }, context);
		assert.equal(await linkCount(thing), 2);
		await store.unlink({ workspace: pi, thing }, context);
		assert.equal(await linkCount(thing), 1);
		await store.unlink({ workspace: team, thing }, context);
		assert.equal(await linkCount(thing), undefined);
	});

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
