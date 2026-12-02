// The archive (`archive.ts`, target §8 "Archived workspaces"): one commit sets one value, no other archive's, on every
// live row of a workspace's subtree (its lines, links, members, switches, ticks; the rows naming its sessions' agents
// elsewhere; the things no live link keeps; the marks on all of these), and the store's caches drop them, while the
// rows stay on disk; a restore takes back exactly what that archive took (a session archived before keeps its archive),
// and one inside an archived workspace, through the nearest live one, brings each archived workspace between back with
// what is at it, not its other children; archiving that workspace again takes only what is live; a write racing an
// archive is refused at its turn; the values stay unique when the clock goes back; a removal clears archived
// descendants; a thing whose last live link goes while archived links keep it is archived with them, its link's
// restore bringing it back.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { bool, BACKGROUND_CONTEXT as context, defineFacet, defineMark, type Reference } from "@earendil-works/p4/v1";
import { serveMarks } from "@earendil-works/p4/v1/server";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import { type Party, partyKey, type Source } from "../contract.ts";
import type { World as TheWorld } from "../world.ts";
import { Board, TestLeaf } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };
const Pinned = defineMark("test.pinned", bool(), false);
const MARKS = { name: "p4-test-marks", facet: defineFacet((host) => serveMarks(host, [Pinned])) };

let w: World;
let engine: TheWorld;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	({ w, engine } = await worldWithEngine(context, [MARKS]));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A workspace of kind `kind` (plain) under `parent`. */
const workspace = (parent: string, name: string, kind = "things.plain") =>
	store.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, context);

/** A board made in `workspace`. */
const board = (where: string, name: string) =>
	store.make({ kind: Board.name, name, workspace: where, input: {}, by: BY }, context);

/** A person put into `where`; their party. */
async function person(name: string, where: string): Promise<Party & { kind: "person" }> {
	const party = { kind: "person", person: await store.createPerson({ name, madeBy: BY }, context) } as const;
	await store.putParty({ workspace: where, party, source: BY }, context);
	return party;
}

/** Archives (`archived`) or restores `thing` through `parent`, as server code. */
const archive = (parent: string, thing: string, archived = true) =>
	store.setArchived({ parent, thing, archived }, context);

/** The `archivedAt` of the rows of things store table `table` that `match` picks, as the file has them. */
function valuesOf(table: string, match: (row: Record<string, unknown>) => boolean): number[] {
	return w
		.rows(table)
		.filter(match)
		.map((row) => Number(row.archivedAt));
}

/** The `archivedAt` of workspace `id`'s line. */
const lineValue = (id: string) => valuesOf("workspaces", (row) => row.workspace === id)[0];

/** The caches the World reads (the store's, as adopted). */
const caches = () => engine.listReads().c;

describe("one archive, one value", () => {
	it("takes every live row of the subtree with one value, the rows naming its agents elsewhere and the things no live link keeps; the caches drop them, the disk keeps them", async () => {
		const team = await workspace(pi, "Team");
		const kids = await workspace(team, "Kids");
		const session = await workspace(kids, "S", TestLeaf.name);
		const agent: Party = { kind: "agent", session };
		const ada = await person("Ada", team);
		const plan = await board(kids, "Plan");
		const shared = await board(pi, "Shared");
		await store.link({ workspace: kids, thing: shared }, context);
		await store.putParty({ workspace: session, party: agent, source: BY }, context);
		// What Team, outside the subtree, wrote about S's agent: present, given a tick, hidden in a workspace below.
		await store.putParty({ workspace: team, party: agent, source: BY }, context);
		await store.setTicks(
			{ source: BY, ticks: [{ workspace: team, thing: team, party: agent, tick: "link", gives: true }] },
			context,
		);
		const club = await workspace(team, "Club");
		await store.setSwitch({ workspace: club, item: { kind: "party", party: agent }, shown: false }, context);
		await store.setSwitch({ workspace: kids, item: { kind: "thing", thing: shared }, shown: false }, context);
		for (const row of [plan, kids]) {
			await store.setMark({ person: ada.person, workspace: kids, row, mark: Pinned.name, value: true }, context);
		}
		await store.setMark(
			{ person: ada.person, workspace: team, row: shared, mark: Pinned.name, value: true },
			context,
		);

		await archive(team, kids);
		const at = lineValue(kids)!;
		assert.ok(at > 0);
		const inKids = (row: Record<string, unknown>) => row.workspace === kids || row.workspace === session;
		const agentKey = partyKey(agent);
		const taken = [
			lineValue(session),
			...valuesOf("links", inKids),
			...valuesOf("ticks", inKids),
			...valuesOf("workspace-members", inKids),
			...valuesOf("switches", inKids),
			...valuesOf("workspace-members", (row) => row.partyKey === agentKey),
			...valuesOf("ticks", (row) => row.partyKey === agentKey),
			...valuesOf("switches", (row) => row.itemKey === agentKey),
			...valuesOf("things", (row) => row.thing === plan),
			...valuesOf("marks", (row) => row.row === plan || row.row === kids),
		];
		assert.ok(taken.length >= 12, `${taken.length} rows`);
		assert.deepEqual(new Set(taken), new Set([at]));
		// Shared stays: Pi's link keeps it live, with its mark; Team and its own rows stay too.
		assert.deepEqual(
			valuesOf("things", (row) => row.thing === shared),
			[0],
		);
		assert.deepEqual(
			valuesOf("marks", (row) => row.row === shared),
			[0],
		);
		assert.deepEqual(
			new Set(valuesOf("workspace-members", (row) => row.workspace === team && row.partyKey !== agentKey)),
			new Set([0]),
		);

		const c = caches();
		assert.equal(c.workspaces.get({ workspace: kids }), undefined);
		assert.equal(c.workspaces.get({ workspace: session }), undefined);
		assert.equal(c.things.get({ thing: plan }), undefined);
		assert.notEqual(c.things.get({ thing: shared }), undefined);
		assert.equal(c.links.index("here").get(kids).size, 0);
		assert.deepEqual(
			[...c.links.index("byThing").get(shared).values()].map((link) => link.workspace),
			[pi],
		);
		assert.equal(c.members.index("byParty").get(agentKey).size, 0);
		assert.equal(c.ticks.index("here").get(kids).size, 0);
		assert.equal(c.switches.index("here").get(club).size, 0);
		assert.equal(c.marks.index("byRow").get(plan).size, 0);
		assert.equal(c.marks.index("byRow").get(shared).size, 1);

		// Restored: every row it took is back, in the caches too.
		await archive(team, kids, false);
		for (const table of ["workspaces", "links", "ticks", "workspace-members", "switches", "things", "marks"]) {
			assert.deepEqual(new Set(valuesOf(table, () => true)), new Set([0]), table);
		}
		const back = caches();
		assert.notEqual(back.workspaces.get({ workspace: session }), undefined);
		assert.notEqual(back.things.get({ thing: plan }), undefined);
		assert.equal(back.members.index("byParty").get(agentKey).size, 2);
		assert.equal(back.marks.index("byRow").get(plan).size, 1);
	});

	it("restores exactly what its archive took: a session archived before keeps its own archive, its agent's row at the parent and its marks too", async () => {
		const team = await workspace(pi, "Team");
		const y = await workspace(team, "Y");
		const s1 = await workspace(y, "S1", TestLeaf.name);
		const s2 = await workspace(y, "S2", TestLeaf.name);
		// S1's agent put in at Y: a row at Y that S1's archive takes, not Y's.
		const agentAtY = partyKey({ kind: "agent", session: s1 });
		await store.putParty({ workspace: y, party: { kind: "agent", session: s1 }, source: BY }, context);
		const atY = (row: Record<string, unknown>) => row.workspace === y && row.partyKey === agentAtY;
		// A mark on S1: S1's archive takes it, Y's restore leaves it.
		const ada = await person("Ada", y);
		await store.setMark({ person: ada.person, workspace: s1, row: s1, mark: Pinned.name, value: true }, context);
		const onS1 = (row: Record<string, unknown>) => row.row === s1;
		await archive(y, s1);
		const first = lineValue(s1)!;
		assert.deepEqual(valuesOf("workspace-members", atY), [first]);
		await archive(team, y);
		const second = lineValue(y)!;
		assert.ok(second > first);
		assert.deepEqual([lineValue(s2), lineValue(s1)], [second, first]);
		await archive(team, y, false);
		assert.deepEqual([lineValue(y), lineValue(s2), lineValue(s1)], [0, 0, first]);
		assert.deepEqual(valuesOf("workspace-members", atY), [first]);
		assert.deepEqual(valuesOf("marks", onS1), [first]);
		assert.equal(caches().workspaces.get({ workspace: s1 }), undefined);
	});

	it("restores one inside an archived workspace through the nearest live one: the workspaces between with what is at them, not their other children; archiving again takes only what is live", async () => {
		const team = await workspace(pi, "Team");
		const y = await workspace(team, "Y");
		const s1 = await workspace(y, "S1", TestLeaf.name);
		const s2 = await workspace(y, "S2", TestLeaf.name);
		const ada = await person("Ada", y);
		const plan = await board(y, "Plan");
		const notes = await board(s2, "Notes");
		await store.setTicks(
			{ source: BY, ticks: [{ workspace: y, thing: plan, party: ada, tick: "read", gives: true }] },
			context,
		);
		await store.setMark({ person: ada.person, workspace: y, row: y, mark: Pinned.name, value: true }, context);
		await archive(team, y);
		const yValue = lineValue(y)!;

		await archive(team, s1, false);
		// S1 and Y back, with Y's own rows (its link, its member, its tick, its mark); S2 and its board stay archived.
		assert.deepEqual([lineValue(s1), lineValue(y), lineValue(s2)], [0, 0, yValue]);
		const atY = (row: Record<string, unknown>) => row.workspace === y;
		for (const table of ["links", "workspace-members", "ticks"]) {
			assert.deepEqual(new Set(valuesOf(table, atY)), new Set([0]), table);
		}
		assert.deepEqual(
			valuesOf("marks", (row) => row.row === y),
			[0],
		);
		assert.deepEqual(
			valuesOf("things", (row) => row.thing === plan),
			[0],
		);
		assert.deepEqual(
			valuesOf("things", (row) => row.thing === notes),
			[yValue],
		);
		assert.notEqual(caches().links.get({ workspace: y, thing: plan }), undefined);
		assert.equal(caches().workspaces.get({ workspace: s2 }), undefined);

		// Y archived again takes what is live (Y, S1 and their rows), with a new value; S2 keeps Y's first.
		await archive(team, y);
		const again = lineValue(y)!;
		assert.ok(again > yValue);
		assert.deepEqual([lineValue(s1), lineValue(s2)], [again, yValue]);
		assert.deepEqual(
			valuesOf("things", (row) => row.thing === notes),
			[yValue],
		);
		// Restored, Y brings back what that archive took; S2 comes back from Y, through its own archive.
		await archive(team, y, false);
		assert.deepEqual([lineValue(y), lineValue(s1), lineValue(s2)], [0, 0, yValue]);
		await archive(y, s2, false);
		assert.deepEqual([lineValue(s2), ...valuesOf("things", (row) => row.thing === notes)], [0, 0]);
	});

	it("gives each archive a value of its own when the clock goes back", async (t) => {
		const team = await workspace(pi, "Team");
		const [a, b, c] = [await workspace(team, "A"), await workspace(team, "B"), await workspace(team, "C")];
		await archive(team, a);
		t.mock.method(Date, "now", () => 1_000);
		await archive(team, b);
		await archive(team, c);
		const values = [lineValue(a)!, lineValue(b)!, lineValue(c)!];
		assert.deepEqual(values, [values[0], values[0]! + 1, values[0]! + 2]);
		// A restore of B takes back B's alone.
		await archive(team, b, false);
		assert.deepEqual([lineValue(a), lineValue(b), lineValue(c)], [values[0], 0, values[2]]);
	});
});

describe("around an archive", () => {
	it("refuses a write racing it at its turn: a link, a put-in and a make into the subtree find no workspace", async () => {
		const team = await workspace(pi, "Team");
		const kids = await workspace(team, "Kids");
		const inner = await workspace(kids, "Inner");
		const shared = await board(pi, "Shared");
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const archiving = archive(team, kids);
		const racing = await Promise.allSettled([
			store.link({ workspace: inner, thing: shared }, context),
			store.putParty({ workspace: inner, party: { kind: "person", person: ada }, source: BY }, context),
			board(inner, "Late"),
		]);
		await archiving;
		assert.deepEqual(
			racing.map((settled) => settled.status),
			["rejected", "rejected", "rejected"],
		);
		assert.ok(!w.rows("links").some((row) => row.workspace === inner));
		assert.ok(!w.rows("workspace-members").some((row) => row.workspace === inner));
	});

	it("is cleared by its ancestor's removal: every archived row below goes", async () => {
		const team = await workspace(pi, "Team");
		const kids = await workspace(team, "Kids");
		const inner = await workspace(kids, "Inner");
		const plan = await board(inner, "Plan");
		await person("Ada", inner);
		await archive(team, kids);
		await store.removeWorkspace({ workspace: team }, context);
		await eventually(
			() => w.runs("things.remove"),
			(n) => n === 0,
		);
		const gone = new Set([team, kids, inner]);
		assert.ok(!w.rows("workspaces").some((row) => gone.has(String(row.workspace))));
		assert.ok(!w.rows("links").some((row) => gone.has(String(row.workspace))));
		assert.ok(!w.rows("workspace-members").some((row) => gone.has(String(row.workspace))));
		assert.ok(!w.rows("things").some((row) => row.thing === plan));
	});

	it("archives a thing whose last live link goes while archived links keep it; their restore brings it back", async () => {
		const team = await workspace(pi, "Team");
		const kids = await workspace(team, "Kids");
		const club = await workspace(team, "Club");
		const plan = await board(kids, "Plan");
		await store.link({ workspace: club, thing: plan }, context);
		const notes = await board(kids, "Notes");
		await store.link({ workspace: team, thing: notes }, context);
		await archive(team, kids);
		assert.deepEqual(
			valuesOf("things", (row) => row.thing === plan || row.thing === notes),
			[0, 0],
		);
		// Unlinked from Club, Plan keeps only its archived link: archived with it.
		assert.deepEqual(await store.unlink({ workspace: club, thing: plan }, context), { kind: "removed" });
		assert.deepEqual(
			valuesOf("things", (row) => row.thing === plan),
			[lineValue(kids)],
		);
		assert.equal(caches().things.get({ thing: plan }), undefined);
		// Notes moves its live link to Club; Club removed, its clear leaves Notes only its archived link: archived too.
		await store.link({ workspace: club, thing: notes }, context);
		await store.unlink({ workspace: team, thing: notes }, context);
		await store.removeWorkspace({ workspace: club }, context);
		await eventually(
			() => w.runs("things.remove"),
			(n) => n === 0,
		);
		assert.deepEqual(
			valuesOf("things", (row) => row.thing === notes),
			[lineValue(kids)],
		);
		await archive(team, kids, false);
		assert.deepEqual(
			valuesOf("things", (row) => row.thing === plan || row.thing === notes),
			[0, 0],
		);
		assert.notEqual(caches().things.get({ thing: plan }), undefined);
		assert.notEqual(caches().things.get({ thing: notes }), undefined);
	});
});

describe("a row's stamp is the archive that holds it out (Astra, round 8)", () => {
	it("a thing archived by its last live link going takes everyone's marks on it out with it", async () => {
		const a = await workspace(pi, "A");
		const b = await workspace(pi, "B");
		const plan = await board(a, "Plan");
		const ann = await person("Ann", b);
		await store.link({ workspace: b, thing: plan }, context);
		await store.setMark({ person: ann.person, workspace: b, row: plan, mark: Pinned.name, value: true }, context);
		await archive(pi, a);
		await store.unlink({ workspace: b, thing: plan }, context);
		const value = lineValue(a)!;
		assert.deepEqual(
			valuesOf("things", (row) => row.thing === plan),
			[value],
		);
		assert.deepEqual(
			valuesOf("marks", (row) => row.row === plan),
			[value],
		);
		assert.equal(caches().marks.index("byRow").get(plan).size, 0);
		// Its archive's restore brings the thing and its mark back.
		await archive(pi, a, false);
		assert.deepEqual(
			valuesOf("marks", (row) => row.row === plan),
			[0],
		);
	});

	it("restoring one of two archives leaves out a row the other still holds: a session's agent put in a sibling", async () => {
		const a = await workspace(pi, "A", TestLeaf.name);
		const b = await workspace(pi, "B");
		const agent: Party = { kind: "agent", session: a };
		const inB = (row: Record<string, unknown>) => row.workspace === b && row.partyKey === partyKey(agent);
		await store.putParty({ workspace: b, party: agent, source: BY }, context);
		await archive(pi, a);
		await archive(pi, b);
		await archive(pi, a, false);
		// B still holds it out: B's stamp, out of the caches.
		assert.deepEqual(valuesOf("workspace-members", inB), [lineValue(b)]);
		assert.equal(caches().members.index("here").get(b).size, 0);
		await archive(pi, b, false);
		assert.deepEqual(valuesOf("workspace-members", inB), [0]);
	});

	it("restoring the sibling first leaves out the row its archived session holds, and the session's restore brings it", async () => {
		const a = await workspace(pi, "A", TestLeaf.name);
		const b = await workspace(pi, "B");
		const agent: Party = { kind: "agent", session: a };
		const inB = (row: Record<string, unknown>) => row.workspace === b && row.partyKey === partyKey(agent);
		await store.putParty({ workspace: b, party: agent, source: BY }, context);
		await archive(pi, b);
		await archive(pi, a);
		await archive(pi, b, false);
		assert.deepEqual(valuesOf("workspace-members", inB), [lineValue(a)]);
		assert.equal(
			[...caches().members.index("here").get(b).values()].some((row) => row.partyKey === partyKey(agent)),
			false,
		);
		await archive(pi, a, false);
		assert.deepEqual(valuesOf("workspace-members", inB), [0]);
	});
});
