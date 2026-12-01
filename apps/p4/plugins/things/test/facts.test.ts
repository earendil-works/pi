// The thing facts map and the patch rule (`facts.ts`, `access.ts`, decision 176), on the things plugin's host: one
// entry per thing a loaded workspace links, shared by every workspace that links it; a rename patched by one keyed
// read, no workspace read again, told to the `Gives` views that show the thing and to nothing else; a link or unlink
// reads no thing's facts (the link count is the store's, no answer's): `linkCount` right after a make, a link
// elsewhere, an unlink, the last unlink (the thing gone), a workspace's removal, and racing link/unlink pairs; access
// facts still read the touched workspace again whole (a grant, a switch, a member).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FollowObserver, type Reference, until } from "@earendil-works/p4/v1";
import { eventually, within } from "../../../test/until.ts";
import { AccessIndex, type Answers } from "../access.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { FactsMap } from "../facts.ts";
import type { Reader } from "../reader.ts";
import type { KindsLookup, WorkspaceEntries } from "../rules.ts";
import { Board, NO_CATALOG } from "./kinds.ts";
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
		const plan = { name: "Plan", familyMember: "test.board", memberVersion: 1, memberFingerprint: "f" };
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

describe("a facts change found by a whole re-read (Fable, Astra)", () => {
	/** An index over workspaces `links` names (each linking those things, Ada present), the facts as `facts` says now. */
	const indexOver = (links: Record<string, string[]>, facts: Map<string, { name: string; linkCount: number }>) => {
		const reads = { facts: 0 };
		const factsOf = (thing: string) => ({
			...facts.get(thing)!,
			familyMember: "board",
			memberVersion: 1,
			memberFingerprint: "f",
		});
		const entriesOf = (id: string): WorkspaceEntries => ({
			id,
			familyMember: "things.plain",
			memberVersion: 1,
			memberFingerprint: "f",
			name: id,
			parent: "",
			archived: undefined,
			showsThings: true,
			showsPeople: true,
			links: new Map(links[id]!.map((thing) => [thing, "board"])),
			members: new Set(["person/p"]),
			switches: new Map(),
			ticks: links[id]!.map((thing) => ({
				thing,
				party: "everyone",
				who: { kind: "everyone" } as const,
				source: { kind: "plugin", plugin: "test" } as const,
				audience: "people" as const,
				tick: "a",
				gives: true,
			})),
			ownTicks: [],
		});
		const reader: Reader = {
			workspace: async (id) => ({
				entries: entriesOf(id),
				facts: new Map(links[id]!.map((thing) => [thing, factsOf(thing)])),
			}),
			person: async () => ({ owner: false, groups: [] }),
			facts: async (thing) => {
				reads.facts++;
				return factsOf(thing);
			},
			meetings: async () => new Set(),
			group: async () => undefined,
		};
		const kinds: KindsLookup = {
			tickFor: () => "all",
			ticksOf: () => ["a"],
			peopleTicksOf: () => ["a"],
			versionOf: () => 1,
			stackingOf: () => "all",
		};
		const index = new AccessIndex(reader, () => kinds, NO_CATALOG, context);
		const heard: Record<string, Answers[]> = {};
		const attach = async (workspace: string) => {
			const into: Answers[] = [];
			heard[workspace] = into;
			const observer: FollowObserver<unknown> = {
				advance: (call) => void (call.kind === "value" && into.push(call.value as Answers)),
				end: () => {},
			};
			await index.attach(workspace, { kind: "person", person: "p" }, observer, context);
		};
		return { index, reads, heard, attach };
	};

	it("is told to every view showing the thing, its keyed read skipped", async () => {
		const facts = new Map([["sketch", { name: "Sketch", linkCount: 2 }]]);
		const { index, reads, heard, attach } = indexOver({ a: ["sketch"], b: ["sketch"] }, facts);
		await attach("a");
		await attach("b");
		// One commit: b written to (an access fact, read again whole) and the thing renamed.
		facts.set("sketch", { name: "Plan", linkCount: 2 });
		await index.commit(async (touched) => {
			touched.workspaces.add("b");
			touched.facts.add("sketch");
			return null;
		});
		assert.equal(heard.b!.at(-1)?.sketch?.name, "Plan");
		assert.equal(heard.a!.at(-1)?.sketch?.name, "Plan", "a's view shows the thing too");
		assert.equal(reads.facts, 0, "the re-read brought the facts: no keyed read");
	});

	it("a mixed commit (one thing's facts re-read, another's patched by key) tells every link of each, nothing else", async () => {
		const facts = new Map([
			["sketch", { name: "Sketch", linkCount: 2 }],
			["log", { name: "Log", linkCount: 2 }],
			["memo", { name: "Memo", linkCount: 1 }],
		]);
		const links = { a: ["sketch", "log"], b: ["sketch"], c: ["log"], d: ["memo"], f: ["sketch"] };
		const { index, reads, heard, attach } = indexOver(links, facts);
		for (const workspace of Object.keys(links)) await attach(workspace);
		const told = Object.fromEntries(Object.entries(heard).map(([id, into]) => [id, into.length]));
		// One commit: b links the log, which is renamed (both read with b again); the memo is renamed (a keyed read).
		links.b = ["sketch", "log"];
		facts.set("log", { name: "Journal", linkCount: 3 });
		facts.set("memo", { name: "Note", linkCount: 1 });
		await index.commit(async (touched) => {
			touched.workspaces.add("b");
			touched.facts.add("log");
			touched.facts.add("memo");
			return null;
		});
		assert.equal(reads.facts, 1, "only the memo is read by key");
		for (const id of ["a", "b", "c"]) assert.equal(heard[id]!.at(-1)?.log?.name, "Journal", id);
		assert.equal(heard.d!.at(-1)?.memo?.name, "Note");
		// f shows only the sketch, whose facts did not change: not told.
		assert.deepEqual(Object.fromEntries(Object.entries(heard).map(([id, into]) => [id, into.length - told[id]!])), {
			a: 1,
			b: 1,
			c: 1,
			d: 1,
			f: 0,
		});
	});

	it("a link or unlink elsewhere reads only the re-read workspace and asks only its views: no facts read for a count (Fable)", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const [team, club, other] = [await plain(pi, "Team"), await plain(pi, "Club"), await plain(pi, "Other")];
		for (const at of [team, club, other]) {
			await store.putParty({ workspace: at, party: { kind: "person", person: ada }, source: BY }, context);
		}
		const plan = await board(team, "Plan");
		const views = [team, club, other].map((workspace) =>
			w.host.hold(Gives, { workspace, caller: `person:${ada}` }, context),
		);
		for (const ref of views) await until(ref.state, (state) => state.kind === "live", within("live", context));
		const step = async (write: () => Promise<unknown>) => {
			const [reads, asked] = [w.count("things.access.reads"), w.count("things.access.asked")];
			await write();
			return [w.count("things.access.reads") - reads, w.count("things.access.asked") - asked];
		};
		// The link into Club re-reads Club (5 reads; the count comes with it): only Club's view is asked (an access
		// fact).
		assert.deepEqual(await step(() => store.link({ workspace: club, thing: plan }, context)), [5, 1]);
		assert.equal(await linkCount(plan), 2);
		// The unlink from Club: Club read again, and no keyed read of Plan (its count is no answer's).
		assert.deepEqual(await step(() => store.unlink({ workspace: club, thing: plan }, context)), [5, 1]);
		// Three loaded links (Team, Club, Other): the same.
		await store.link({ workspace: club, thing: plan }, context);
		assert.deepEqual(await step(() => store.link({ workspace: other, thing: plan }, context)), [5, 1]);
		assert.deepEqual(await step(() => store.unlink({ workspace: other, thing: plan }, context)), [5, 1]);
		// A rename after it all is still one keyed read, told to the two views showing Plan (Team's, Club's).
		assert.deepEqual(await step(() => store.rename({ thing: plan, name: "Plan B" }, context)), [1, 2]);
		for (const ref of views) ref.release();
	});

	it("a joined link asks only the workspace it joins (Astra's case; a count is no answered fact)", async () => {
		const team = await plain(pi, "Team");
		const plan = await board(pi, "Plan");
		const owner = (await store.machineOwner({}, context)).person;
		const views = await Promise.all(
			[pi, team].map((workspace) => w.host.get(Gives, { workspace, caller: `person:${owner}` }, context)),
		);
		for (const view of views) assert.equal(view.answers.value[plan]?.name, "Plan");
		const before = w.count("things.access.asked");
		await store.link({ workspace: team, thing: plan }, context);
		assert.equal(w.count("things.access.asked") - before, 1, "Team's view (read again); Pi's answers carry no count");
		for (const view of views) view.release();
	});

	it("a link among 50 watched workspaces asks one view (Fable's repro)", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		await store.putParty({ workspace: pi, party: { kind: "person", person: ada }, source: BY }, context);
		const plan = await board(pi, "Plan");
		const spaces: string[] = [];
		for (let i = 0; i < 50; i++) spaces.push(await plain(pi, `w${i}`));
		const views = spaces.map((workspace) => w.host.hold(Gives, { workspace, caller: `person:${ada}` }, context));
		for (const ref of views) await until(ref.state, (state) => state.kind === "live", within("live", context));
		const before = w.count("things.access.asked");
		await store.link({ workspace: spaces[0]!, thing: plan }, context);
		assert.equal(w.count("things.access.asked") - before, 1);
		for (const ref of views) ref.release();
	});
});
