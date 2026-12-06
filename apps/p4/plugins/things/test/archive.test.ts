// The archive (`archive.ts`, target §8 "Archived workspaces"): one commit sets one value, no other archive's, on every
// live row of a workspace's subtree (its lines, links, members, switches, ticks; the rows naming its sessions' agents
// elsewhere; the things no live link keeps; the marks on all of these), and the store's caches drop them, while the
// rows stay on disk; a restore takes back exactly what that archive took (a session archived before keeps its archive),
// and one inside an archived workspace, through the nearest live one, brings each archived workspace between back with
// what is at it, not its other children; archiving that workspace again takes only what is live; a write racing an
// archive is refused at its turn; the values stay unique when the clock goes back; a removal clears archived
// descendants; a thing whose last live link goes while archived links keep it is archived with them, its link's
// restore bringing it back; a fixed thing archived and restored with its workspace stays fixed, linked only there.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	obj,
	plugin,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { serveMarks, workspaceServer } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { ThingsStore, WorkspaceKinds } from "../contract.server.ts";
import { type Party, partyKey, type Source, sessionOf } from "../contract.ts";
import { NO_PARENT } from "../tables.ts";
import { TreeWrites } from "../tree.ts";
import type { World as TheWorld } from "../world.ts";
import { Board, FIXED_FACET, Fixture, resetFixed, TestLeaf, TestRoom, TestSession } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };
const Pinned = testNames.mark("pinned", bool(), false);
const MARKS = { name: "p4-test-marks", facet: defineFacet((host) => serveMarks(host, [Pinned])) };
/** A workspace kind that holds workspaces and has a session's agents (a coordinator's). */
const AgentContainer = testNames.workspace("cohort", { leaf: false, agent: true, makers: "anyone", input: obj({}) });
const COHORT = { name: "p4-test-cohort", facet: defineFacet((host) => workspaceServer(host, AgentContainer, {})) };

let w: World;
let engine: TheWorld;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	({ w, engine } = await worldWithEngine(context, [MARKS, COHORT]));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A workspace of kind `kind` (plain) under `parent`. */
const workspace = (parent: WorkspaceId, name: string, kind = "@earendil-works/p4-things.plain") =>
	store.makeWorkspace({ kind: ids.kind(kind), workspace: parent, name, input: {}, by: BY }, context);

/** A board made in `workspace`. */
const board = (where: string, name: string) =>
	store.make({ kind: Board.name, name, workspace: ids.workspace(where), input: {}, by: BY }, context);

/** A person put into `where`; their party. */
async function person(name: string, where: string): Promise<Party & { kind: "person" }> {
	const party = { kind: "person", person: await store.createPerson({ name, madeBy: BY }, context) } as const;
	await store.putParty({ workspace: ids.workspace(where), party, source: BY }, context);
	return party;
}

/** Archives (`archived`) or restores `thing` through `parent`, as server code. */
const archive = (parent: WorkspaceId, workspace: WorkspaceId, archived = true) =>
	store.setArchived({ parent, workspace, archived }, context);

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
		const agent: Party = { kind: "agent", session: sessionOf(session) };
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
		const agentAtY = partyKey({ kind: "agent", session: sessionOf(s1) });
		await store.putParty({ workspace: y, party: { kind: "agent", session: sessionOf(s1) }, source: BY }, context);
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
			() => w.runs("@earendil-works/p4-things.remove"),
			(n) => n === 0,
		);
		const gone = new Set([team, kids, inner]);
		assert.ok(!w.rows("workspaces").some((row) => gone.has(ids.workspace(String(row.workspace)))));
		assert.ok(!w.rows("links").some((row) => gone.has(ids.workspace(String(row.workspace)))));
		assert.ok(!w.rows("workspace-members").some((row) => gone.has(ids.workspace(String(row.workspace)))));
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
			() => w.runs("@earendil-works/p4-things.remove"),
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
		const agent: Party = { kind: "agent", session: sessionOf(a) };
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
		const agent: Party = { kind: "agent", session: sessionOf(a) };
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

describe("a restore is one computation: a row of an archive it involves comes back iff every workspace it names is live after it", () => {
	/** Waits until every committed make has run its `made` (an archive waits for them). */
	const drained = () =>
		eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);

	// Astra, round 9: one archive of Team stamps both siblings and the rows between them with one value.
	for (const restored of ["place", "session"] as const) {
		it(`restoring only the ${restored} of one archive leaves out the rows naming both while the other stays archived`, async () => {
			const team = await workspace(pi, "Team");
			const a = await workspace(team, "A", TestSession.name);
			const b = await workspace(team, "B");
			const agent: Party = { kind: "agent", session: sessionOf(a) };
			const key = partyKey(agent);
			await store.putParty({ workspace: b, party: agent, source: BY }, context);
			await store.setTicks(
				{ source: BY, ticks: [{ workspace: b, thing: b, party: agent, tick: "link", gives: true }] },
				context,
			);
			await store.setSwitch({ workspace: b, item: { kind: "party", party: agent }, shown: false }, context);
			await drained();
			await archive(pi, team);
			const stamp = lineValue(team)!;
			const spanning = () =>
				["workspace-members", "ticks", "switches"].flatMap((table) =>
					valuesOf(table, (row) => row.workspace === b && (row.partyKey === key || row.itemKey === key)),
				);
			await archive(pi, restored === "place" ? b : a, false);
			assert.deepEqual([lineValue(a), lineValue(b)], restored === "place" ? [stamp, 0] : [0, stamp]);
			assert.deepEqual(spanning(), [stamp, stamp, stamp]);
			// The other's restore (now right below the live Team) brings them back.
			await archive(team, restored === "place" ? a : b, false);
			assert.deepEqual(spanning(), [0, 0, 0]);
		});
	}

	// Astra, round 9: S archived alone, then Team; S's restore brings Team back too, and every read comes before the
	// writes (a line read after a bulk write is refused).
	it("restores through an archived ancestor whose agent sits elsewhere, reading everything before it writes", async () => {
		const team = await workspace(pi, "Team", AgentContainer.name);
		const inside = await workspace(team, "Inside");
		const s = await workspace(team, "S", TestSession.name);
		const other = await workspace(pi, "Other");
		const sAgent: Party = { kind: "agent", session: sessionOf(s) };
		const teamAgent: Party = { kind: "agent", session: sessionOf(team) };
		await store.putParty({ workspace: inside, party: sAgent, source: BY }, context);
		await store.putParty({ workspace: other, party: teamAgent, source: BY }, context);
		await drained();
		await archive(team, s);
		await archive(pi, team);
		await archive(pi, s, false);
		assert.equal(lineValue(team), 0);
		assert.equal(lineValue(s), 0);
		assert.ok(lineValue(inside)! > 0);
		// Inside stays archived and holds S's agent's row out with its own stamp; Team's agent is back in Other.
		assert.deepEqual(
			valuesOf("workspace-members", (r) => r.workspace === inside && r.partyKey === partyKey(sAgent)),
			[lineValue(inside)],
		);
		assert.deepEqual(
			valuesOf("workspace-members", (r) => r.workspace === other && r.partyKey === partyKey(teamAgent)),
			[0],
		);
		await archive(team, inside, false);
		assert.deepEqual(
			valuesOf("workspace-members", (r) => r.workspace === inside && r.partyKey === partyKey(sAgent)),
			[0],
		);
	});

	// Astra, round 9: each of n sessions' agents put into a destination of its own; a restore of the sessions alone
	// names each agent key a bounded number of times, never once per destination.
	it("binds a number of agent keys linear in the rows it moves, however the rows spread over destinations", async (t) => {
		const samples: number[] = [];
		for (const n of [8, 16]) {
			const project = await workspace(pi, `Project ${n}`);
			const elsewhere = await workspace(pi, `Elsewhere ${n}`);
			for (let i = 0; i < n; i++) {
				const session = await workspace(project, `S${i}`, TestSession.name);
				const destination = await workspace(elsewhere, `B${i}`);
				await store.putParty(
					{ workspace: destination, party: { kind: "agent", session: sessionOf(session) }, source: BY },
					context,
				);
			}
			await drained();
			await archive(pi, project);
			await archive(pi, elsewhere);
			const db = new DatabaseSync(":memory:");
			const statement = Object.getPrototypeOf(db.prepare("select 1"));
			const run = statement.run;
			let keys = 0;
			const mocked = t.mock.method(statement, "run", function (this: { sourceSQL: string }, ...params: unknown[]) {
				if (this.sourceSQL.startsWith("UPDATE")) {
					for (const value of params) {
						if (typeof value === "string" && value.startsWith('["agent/')) keys += JSON.parse(value).length;
					}
				}
				return run.apply(this, params);
			});
			try {
				await archive(pi, project, false);
			} finally {
				mocked.mock.restore();
				db.close();
			}
			samples.push(keys);
		}
		assert.ok(samples[0]! > 0, `${samples}`);
		assert.ok(samples[1]! <= 2.5 * samples[0]!, `${samples}`);
	});
	// Astra, round 10: n workspaces archived one by one from the deepest, the deepest restored through Pi: every read
	// names the n archives and the n workspaces once, never each archive with every workspace.
	it("reads a restore through n archives with a number of keys bound linear in n", async (t) => {
		const samples: number[] = [];
		for (const n of [8, 16]) {
			const chain = [pi];
			for (let i = 0; i < n; i++) chain.push(await workspace(chain.at(-1)!, `W${n}.${i}`));
			await drained();
			for (let i = n; i > 0; i--) await archive(chain[i - 1]!, chain[i]!);
			const idList = new Set(chain.slice(1));
			const db = new DatabaseSync(":memory:");
			const statement = Object.getPrototypeOf(db.prepare("select 1"));
			let keys = 0;
			const mocks = ["get", "all", "iterate"].map((method) => {
				const original = statement[method];
				return t.mock.method(statement, method, function (this: { sourceSQL: string }, ...params: unknown[]) {
					for (const value of params) {
						if (typeof value !== "string" || !value.startsWith("[")) continue;
						const listed: unknown = JSON.parse(value);
						if (!Array.isArray(listed)) continue;
						for (const id of listed)
							if (typeof id === "string" && idList.has(ids.workspace(id.replace(/^agent\//, "")))) keys++;
					}
					return original.apply(this, params);
				});
			});
			try {
				await archive(pi, chain.at(-1)!, false);
			} finally {
				for (const mocked of mocks) mocked.mock.restore();
				db.close();
			}
			assert.deepEqual(chain.slice(1).map(lineValue), Array(n).fill(0));
			samples.push(keys);
		}
		assert.ok(samples[0]! > 0, `${samples}`);
		assert.ok(samples[1]! <= 2.5 * samples[0]!, `${samples}`);
	});
});

describe("a fixed thing archived with its workspace", () => {
	it("a room archived and restored keeps its fixed thing fixed, linked only there, its refusals holding", async () => {
		await w.close(context);
		({ w, engine } = await worldWithEngine(context, [MARKS, COHORT, FIXED_FACET]));
		store = await w.host.get(ThingsStore, {}, context);
		await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestRoom.name), context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		resetFixed();
		const team = await workspace(pi, "Team");
		const ada = await person("Ada", team);
		const room = await store.makeWorkspace(
			{ kind: TestRoom.name, name: "Room", workspace: team, input: {}, by: ada },
			context,
		);
		const fixture = ids.thing(String(w.rows("things").find((row) => row.kind === Fixture.name)?.thing));
		/** What `promise` ends in: `made`, or its rejection's text. */
		const refused = (promise: Promise<unknown>) =>
			promise.then(
				() => "made",
				(error: Error) => error.message,
			);
		/** The fixture's row on disk: its fixed mark and archive value; and where it is linked. */
		const onDisk = () => {
			const row = w.rows("things").find((one) => one.thing === fixture);
			const links = w.rows("links").filter((link) => link.thing === fixture);
			return [row?.fixed, Number(row?.archivedAt) !== 0, links.map((link) => link.workspace)];
		};
		// The fixed thing's `made` runs first: an archive waits for it (still being set up).
		await until(store.madePending, (pending) => pending.length === 0, context);
		await archive(team, room);
		// Out of the caches with its room, kept on disk with its mark.
		assert.equal(caches().things.get({ thing: fixture }), undefined);
		assert.deepEqual(onDisk(), [1, true, [room]]);
		// The archived fixed member still gives the fixed refusal, not lastLink: its own row is read, not the caches.
		for (const expect of [undefined, "remove", "delete"] as const) {
			const asked = { workspace: room, thing: fixture, ...(expect === undefined ? {} : { expect }) };
			assert.match(await refused(store.unlink(asked, context)), /fixed in its workspace/, String(expect));
		}
		assert.deepEqual(onDisk(), [1, true, [room]]);
		await archive(team, room, false);
		assert.equal(caches().things.get({ thing: fixture })?.fixed, true);
		assert.deepEqual(onDisk(), [1, false, [room]]);
		// Still fixed for good: no link elsewhere, no unlink, no move.
		assert.match(await refused(store.link({ workspace: team, thing: ids.thing(fixture) }, context)), /fixed/);
		assert.match(await refused(store.unlink({ workspace: room, thing: ids.thing(fixture) }, context)), /fixed/);
		assert.match(
			await refused(store.move({ workspace: team, from: room, thing: ids.thing(fixture) }, context)),
			/fixed/,
		);
		assert.deepEqual(onDisk(), [1, false, [room]]);
	});
});

describe("whether a workspace of a kind exists, not removed", () => {
	it("counts a live one and an archived one, not a kind with none", async () => {
		const team = await workspace(pi, "Team");
		const cohort = await workspace(team, "Cohort", AgentContainer.name);
		assert.equal(await store.hasWorkspaceOfKind({ kind: AgentContainer.name }, context), true);
		await archive(team, cohort);
		assert.equal(await store.hasWorkspaceOfKind({ kind: AgentContainer.name }, context), true);
		assert.equal(await store.hasWorkspaceOfKind({ kind: ids.kind("test.none") }, context), false);
	});

	// Astra, coding round-1 recheck: a line below a removed workspace, its subtree cut and not swept yet, is no
	// workspace.
	it("doesn't count one below a removed workspace before the sweep, and finds a later one that stands", async (t) => {
		const team = await workspace(pi, "Team");
		const gone = await workspace(team, "Gone", AgentContainer.name);
		await workspace(gone, "Inner", AgentContainer.name);
		t.mock.method(TreeWrites.prototype, "clear", async () => {
			throw new Error("the removal's sweep held");
		});
		t.mock.method(console, "error", () => {});
		await store.removeWorkspace({ workspace: team }, context);
		assert.equal(await store.hasWorkspaceOfKind({ kind: AgentContainer.name }, context), false);
		// A standing one sorting after the cut ones is still found.
		await workspace(pi, "Zed", AgentContainer.name);
		assert.equal(await store.hasWorkspaceOfKind({ kind: AgentContainer.name }, context), true);
	});
});
