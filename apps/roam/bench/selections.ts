// What people's Selections cost the World (target §14, "Selections"): 50 people of one group, each holding a Selection of
// everything below one place, at 200 places holding 5,000 sessions and 5,000 things (400 of each in a quick run).
// Measured for a Selection of the sessions and one of the things alike, so the two compare row by row: one person's
// opened (its candidates evaluated and sorted), the heap one open Selection holds, and the World's time inside a commit
// with the 50 open: the group's role changed at the place the Selections are of (all 50 built again), at a tenth of the
// tree below it (those rows in all 50), one person's changed there (in theirs alone), a role on one session or thing (its
// row in one view), one row's activity (its row in all 50); then the things grouped by place, one person's role at a
// folder changed (its rows' order lost: one pass over theirs), a session Private and shared again, and archived, one
// holding a thing (a pass over all 50) and one holding none; and an owner's Selection of the things opened.
// Run from apps/roam with Node 26, on an otherwise idle machine:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/selections.ts

import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	type Party,
	type PersonId,
	type Role,
	type Source,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../src/things/contract.server.ts";
import type { ViewSpec } from "../src/things/selection-spec.ts";
import { NO_PARENT } from "../src/things/tables.ts";
import type { View } from "../src/things/world-view.ts";
import { Board, TestArea, TestLeaf } from "../test/things/kinds.ts";
import { worldWithEngine } from "../test/things/world.ts";
import { benchResults } from "./support/result.ts";

const results = benchResults("selections");
const PEOPLE = 50;
/** The places right below the Selections' workspace, and those right below each of them: 200 with them. */
const DEPARTMENTS = 10;
const FOLDERS = 19;
/** Sessions, and things, in each of the 200 places. */
const EACH = results.runs(25, 2);
const ROUNDS = results.runs(20, 10);
const BY: Source = { kind: "plugin", plugin: ids.plugin("bench") };

// The heap is read after full collections, as `bench:compare` runs the bench without flags.
setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

/** The heap in bytes once settled: full collections, a turn of the event loop after each. */
async function heap(): Promise<number> {
	for (let i = 0; i < 6; i++) {
		gc();
		await new Promise((resolve) => setImmediate(resolve));
	}
	return process.memoryUsage().heapUsed;
}

const { w, engine } = await worldWithEngine(context, [], { recording: "none" });
const store = await w.host.get(ThingsStore, {}, context);
const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
const place = (parent: WorkspaceId, name: string, kind = TestArea.name) =>
	store.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, context);
const setRole = (workspace: WorkspaceId, party: Party, role: Role, thing?: ThingId) =>
	store.setRole({ workspace, ...(thing === undefined ? {} : { thing }), party, role, source: BY, by: BY }, context);

// The tree: one company, 200 places below it, each with its sessions and its things.
const company = await place(pi, "Company");
const departments: WorkspaceId[] = [];
const places: WorkspaceId[] = [];
for (let i = 0; i < DEPARTMENTS; i++) {
	const department = await place(company, `department ${i}`);
	departments.push(department);
	places.push(department);
	for (let j = 0; j < FOLDERS; j++) places.push(await place(department, `folder ${i}-${j}`));
}
const sessions: WorkspaceId[] = [];
const things: ThingId[] = [];
for (const [i, at] of places.entries()) {
	for (let j = 0; j < EACH; j++) {
		sessions.push(await place(at, `session ${i}-${j}`, TestLeaf.name));
		const made = { kind: Board.name, workspace: at, name: `board ${i}-${j}`, input: {}, by: BY };
		things.push(await store.make(made, context));
	}
}
// The people: one group, present in the company through it.
const group = await store.makeGroup({ name: "Everyone", managedBy: { kind: "people" } }, context);
const everyone: Party = { kind: "group", group };
const people: PersonId[] = [];
for (let i = 0; i < PEOPLE; i++) {
	const person = await store.createPerson({ name: `Person ${i}`, madeBy: BY }, context);
	await store.addToGroup({ group, person, source: BY }, context);
	people.push(person);
}
await setRole(company, everyone, "participant");

/** What `person` holds: everything of `kind` below the company, newest first. */
const spec = (person: PersonId, kind: KindName): ViewSpec => ({
	viewer: { kind: "person", person },
	under: company,
	depth: "everything",
	rows: { kind: "kinds", kinds: [kind] },
	sort: [{ by: "touchedAt", dir: "desc" }],
});

// The World's own time inside each commit, summed over the commits a write makes.
let applied = 0;
const apply = engine.apply.bind(engine);
engine.apply = (commit) => {
	const started = performance.now();
	apply(commit);
	applied += performance.now() - started;
};

/** The World's time in each of `rounds` rounds of `write`. */
async function appliedIn(write: (round: number) => Promise<unknown>, rounds = ROUNDS): Promise<number[]> {
	const samples: number[] = [];
	for (let round = 0; round < rounds; round++) {
		applied = 0;
		await write(round);
		samples.push(applied);
	}
	return samples;
}

/** The time of `person`'s Selection of `kind` opened, each round, closed again. */
function openings(name: string, person: PersonId, kind: KindName, rows: number): void {
	const times: number[] = [];
	for (let round = 0; round <= ROUNDS; round++) {
		const started = performance.now();
		const view = engine.views.open("opened", spec(person, kind));
		times.push(performance.now() - started);
		if (view.rows.length !== rows) throw new Error(`selections: ${view.rows.length} rows, not ${rows}`);
		engine.views.close(view);
	}
	results.time(name, times.slice(1), { cold: times[0]! });
}

const [first] = people as [PersonId];
const high = departments[0]!;
for (const { what, kind, rows, touched, given } of [
	{
		what: "sessions",
		kind: TestLeaf.name,
		rows: sessions.length,
		touched: sessions,
		given: (round: number, party: Party) => setRole(sessions[round]!, party, "editor"),
	},
	{
		what: "things",
		kind: Board.name,
		rows: things.length,
		touched: things,
		given: (round: number, party: Party) =>
			setRole(places[Math.floor(round / EACH)]!, party, "editor", things[round]!),
	},
]) {
	openings(`one person's ${what}: opened`, first, kind, rows);
	const before = await heap();
	const open: View[] = people.map((person) => engine.views.open(`${what}/${person}`, spec(person, kind)));
	results.memory(`one person's ${what}: the heap one open Selection holds`, [((await heap()) - before) / PEOPLE]);
	// None, then the role again: each a change every one of the 50 loses or gains the company, or a department, by.
	const changing = (at: WorkspaceId) => (round: number) =>
		setRole(at, everyone, round % 2 === 0 ? "none" : "participant");
	results.time(`50 people's ${what}: the group's role changed above them all`, await appliedIn(changing(company)));
	results.time(`50 people's ${what}: the group's role changed high in the tree`, await appliedIn(changing(high)));
	const person: Party = { kind: "person", person: first };
	const high1 = await appliedIn((round) => setRole(high, person, round % 2 === 0 ? "none" : "participant"));
	results.time(`50 people's ${what}: one person's role changed high in the tree`, high1);
	results.time(`50 people's ${what}: a role on one of them`, await appliedIn((round) => given(round, person)));
	const facts = (round: number) =>
		store.setFacts({ row: touched[round * 3]!, kind, touchedAt: ids.epochMs(1000 + round) }, context);
	results.time(`50 people's ${what}: one's activity`, await appliedIn(facts));
	for (const view of open) engine.views.close(view);
}
const byPlace = people.map((person) =>
	engine.views.open(`by place/${person}`, { ...spec(person, Board.name), group: "where" }),
);
const atFolder = await appliedIn((round) =>
	setRole(places[1]!, { kind: "person", person: first }, round % 2 === 0 ? "none" : "participant"),
);
results.time("50 people's things by place: one person's role at a folder changed", atFolder);
// A session holding one thing, and one holding none.
const [holding, empty] = sessions as [WorkspaceId, WorkspaceId];
things.push(
	await store.make({ kind: Board.name, workspace: holding, name: "in a session", input: {}, by: BY }, context),
);
for (const [what, session] of [
	["holding a thing", holding],
	["holding none", empty],
] as const) {
	const setPrivate = (round: number) => store.setPrivate({ workspace: session, private: round % 2 === 0 }, context);
	results.time(`50 people's things by place: a session ${what} Private`, await appliedIn(setPrivate));
	const archived = await appliedIn(async (round) => {
		const set = (on: boolean) => store.setArchived({ parent: places[0]!, workspace: session, archived: on }, context);
		if (round > 0) await set(false);
		// The archive alone: a restore names its rows, looked up one by one.
		applied = 0;
		await set(true);
	});
	results.time(`50 people's things by place: a session ${what} archived`, archived);
	await store.setArchived({ parent: places[0]!, workspace: session, archived: false }, context);
}
for (const view of byPlace) engine.views.close(view);
const owner = (await store.machineOwner({}, context)).person;
openings("an owner's things: opened", owner, Board.name, things.length);
await w.close(context);
await results.write();
