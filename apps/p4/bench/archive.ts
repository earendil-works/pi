// The archive's numbers (ERNDL-1379; target §8 "Archived workspaces", §14 "Archive list"): the proof's largest
// project, 10,188 sessions (300 in a quick run), each made by a person (given a role, the maker's row), its agent given
// a role and a board made there: about a dozen rows a session across the World's tables. Measured: the project
// archived and restored end to end (the write's answer: its commit, the World following it inside), the World's own
// part of that commit (`World.apply`, timed around it), and a session's report queued behind it (a fact write issued as
// the archive starts: until it answers); then, each session archived one by one, the archive list of the project as a
// member sees it: its opening (to the first page: its seeks read and judged) and a change reaching it (one more session
// archived: until the list shows it first), and the heap the open list holds (after full collections, its source's
// rows: every visible archived session); and Pi's archive list, the coding rail's, as the same member sees it: its
// opening and the same change reaching it. Run from apps/p4 with Node 26, through heavy.sh bench:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/archive.ts

import { mock } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import {
	ArchivedList,
	type CommitChanges,
	BACKGROUND_CONTEXT as context,
	epochNow,
	type P4Principal,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../plugins/things/contract.server.ts";
import type { Source } from "../plugins/things/contract.ts";
import { sessionOf } from "../plugins/things/contract.ts";
import { NO_PARENT } from "../plugins/things/tables.ts";
import { Board, TestLeaf } from "../plugins/things/test/kinds.ts";
import { world } from "../plugins/things/test/world.ts";
import { World } from "../plugins/things/world.ts";
import { benchResults } from "./support/result.ts";

const results = benchResults("archive");
const SESSIONS = results.runs(10_188, 300);
const ROUNDS = results.runs(5, 2);
const BY: Source = { kind: "plugin", plugin: ids.plugin("bench") };

// The fold's heap is read after full collections, as `bench:compare` runs the bench without flags.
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

// The World's part of each commit, timed around `World.apply` (no recorder: it keeps a record per add, and the seed
// makes tens of thousands of commits).
const applies: number[] = [];
const apply = World.prototype.apply;
mock.method(World.prototype, "apply", function timed(this: World, commit: CommitChanges) {
	const started = performance.now();
	apply.call(this, commit);
	applies.push(performance.now() - started);
});

const w = await world(context, [], { recording: "none" });
const store = await w.host.get(ThingsStore, {}, context);
const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: ids.kind("pi.things.plain"), workspace: parent, name, input: {}, by: BY }, context);
const org = await plain(pi, "Org");
const project = await plain(org, "Project");
const elsewhere = await plain(org, "Elsewhere");
const maker = await store.createPerson({ name: "Maker", madeBy: BY }, context);
await store.setRole(
	{ workspace: project, party: { kind: "person", person: maker }, role: "editor", source: BY, by: BY },
	context,
);
const member = await store.createPerson({ name: "Member", madeBy: BY }, context);
await store.setRole(
	{ workspace: project, party: { kind: "person", person: member }, role: "editor", source: BY, by: BY },
	context,
);

/** A session in `where` made by the maker, its agent given a role, a board made there. */
async function session(where: WorkspaceId, name: string): Promise<SessionId> {
	const by: Source = { kind: "person", person: maker };
	const id = sessionOf(
		await store.makeWorkspace({ kind: TestLeaf.name, workspace: where, name, input: {}, by }, context),
	);
	await store.setRole(
		{ workspace: id, party: { kind: "agent", session: id }, role: "editor", source: BY, by: BY },
		context,
	);
	await store.make({ kind: Board.name, workspace: id, name: `${name} board`, input: {}, by }, context);
	return id;
}

const sessions: SessionId[] = [];
for (let i = 0; i < SESSIONS; i++) sessions.push(await session(project, `s${String(i).padStart(5, "0")}`));
const reporter = await session(elsewhere, "reporter");
const tables = ["workspaces", "things", "places", "roles", "switches", "marks"];
const rows = tables.map((table) => `${table} ${w.rows(table).length}`).join(", ");
console.log(`archive: seeded ${sessions.length} sessions: ${rows}`);

// The project archived and restored, end to end, with a report queued behind each.
const commits: number[] = [];
const worlds: number[] = [];
const reports: number[] = [];
for (let round = 0; round < ROUNDS * 2; round++) {
	const archived = round % 2 === 0;
	const appliedBefore = applies.length;
	const started = performance.now();
	const write = store.setArchived({ parent: org, workspace: project, archived }, context);
	const report = store
		.setFacts({ row: reporter, kind: TestLeaf.name, touchedAt: epochNow() }, context)
		.then(() => performance.now() - started);
	await write;
	commits.push(performance.now() - started);
	reports.push(await report);
	// The archive's own commit is the first applied after it started (the report's comes after it).
	worlds.push(applies[appliedBefore]!);
}
results.time("the largest project archived or restored: to the write's answer", commits);
results.time("the largest project archived or restored: the World's part of its commit", worlds);
results.time("the largest project archived or restored: a report queued behind it", reports);

// Every session archived one by one: the project's archive list, as a member present there sees it (its results keep
// their names from when it was the project's archived fold, so they stay comparable).
for (const id of sessions) await store.setArchived({ parent: project, workspace: id, archived: true }, context);
const principal: P4Principal = { kind: "person", person: member, name: "Member" };
const opens: number[] = [];
const changes: number[] = [];
const held: number[] = [];
// The coding rail's: Pi's archive list, every archived session the member may restore in the Pi.
const rootOpens: number[] = [];
const rootChanges: number[] = [];
let shown = 0;
for (let round = 0; round < ROUNDS; round++) {
	await w.host.root(
		async (ctx) => {
			const before = await heap();
			const started = performance.now();
			const fold = await ctx.get(ArchivedList, { screen: `fold-${round}`, workspace: project });
			(await fold.list.watch(ctx)).start(async () => {});
			await until(fold.list, (list) => list !== undefined && list.rows.length > 0, ctx);
			opens.push(performance.now() - started);
			held.push((await heap()) - before);
			const rootStarted = performance.now();
			const root = await ctx.get(ArchivedList, { screen: `root-${round}`, workspace: pi });
			(await root.list.watch(ctx)).start(async () => {});
			await until(root.list, (list) => list !== undefined && list.rows.length > 0, ctx);
			rootOpens.push(performance.now() - rootStarted);
			// One more session archived, the newest: until the list shows it first (its name kept from when the list was
			// ordered by name, so the results stay comparable).
			const next = await session(project, `!${String(ROUNDS - round).padStart(3, "0")}`);
			const archivedAt = performance.now();
			await store.setArchived({ parent: project, workspace: next, archived: true }, context);
			await until(fold.list, (list) => list.rows[0]?.workspace === next, ctx);
			changes.push(performance.now() - archivedAt);
			await until(root.list, (list) => list.rows[0]?.workspace === next, ctx);
			rootChanges.push(performance.now() - archivedAt);
			shown = fold.list.value.rows.length;
			fold.release();
			root.release();
		},
		context,
		{ principal },
	);
}
results.time("the archived fold of the largest project: its opening", opens);
results.time("the archived fold of the largest project: a session archived, until shown", changes);
results.memory("the archived fold of the largest project: the heap it holds while open", held);
results.count("the archived fold of the largest project: its first page's rows", [shown]);
results.time("Pi's archive list (the coding rail's): its opening", rootOpens);
results.time("Pi's archive list (the coding rail's): a session archived, until shown", rootChanges);
await w.close(context);
await results.write();
