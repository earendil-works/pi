// Moving a workspace (ERNDL-1343's prototype; target §8): the proof's largest project, 10,188 live sessions (300 in a
// quick run) and 512 archived ones (16), made as the archive bench makes them (a person's session, its agent put in, a
// board linked), moved between two Codings under one Org and back. Coding A links five boards (stand-ins for its
// logins and machines, which its sessions' agents get), Coding B three; a group Coding A manages is put into the
// project and into 100 sessions with a tick row each, and one invite joins it: the first move removes those uses.
// Measured, as the move's write answers (its commit, the World following it inside): the move end to end, the World's
// part of its commit (`World.apply`, timed around it), a report queued behind it; the pre-move report (the lost set
// from the World, then the stored choices naming those things through a stand-in index keyed by the thing, or the
// subtree's sessions by key: the cheaper of the two is what a plugin would read); and, with lists open, what they see:
// a member's children list of the project, a member's World view of every session under the Org grouped by where
// (its first row shows the new place once the move is told), and 50 people's small views elsewhere, which a moved line
// rebuilds today (world-views.ts: every view). The stand-in index is plain node:sqlite in a file of its own (a
// sessions plugin's store would read it through Chord's named query: a few µs a page more). Run from apps/p4 with Node
// 24+, through heavy.sh bench:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/move.ts

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { mock } from "node:test";
import {
	ChildrenList,
	type CommitChanges,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	defineWorldView,
	type P4Principal,
	type PluginFacet,
	until,
	ViewList,
} from "@earendil-works/p4/v1";
import { serveWorldViews } from "@earendil-works/p4/v1/server";
import { ThingsStore } from "../plugins/things/contract.server.ts";
import type { Source } from "../plugins/things/contract.ts";
import { moveLosses } from "../plugins/things/move-report.ts";
import { Board, TestLeaf } from "../plugins/things/test/kinds.ts";
import { world } from "../plugins/things/test/world.ts";
import { World } from "../plugins/things/world.ts";
import { benchResults } from "./support/result.ts";

const results = benchResults("move");
const SESSIONS = results.runs(10_188, 300);
const ARCHIVED = results.runs(512, 16);
const ROUNDS = results.runs(6, 2);
const UNRELATED = results.runs(50, 5);
const GROUP_SESSIONS = Math.min(100, SESSIONS);
const BY: Source = { kind: "plugin", plugin: "bench" };

/** Every session under a workspace grouped by where it is, by name: a sidebar's view across projects. */
const ByPlace = defineWorldView("bench.by-place", {
	of: { kind: "kinds", kinds: [TestLeaf.name] },
	depth: "below",
	group: "where",
	sort: [{ by: "name", dir: "asc" }],
});
/** The sessions right in a workspace, newest first. */
const Newest = defineWorldView("bench.newest", {
	of: { kind: "kinds", kinds: [TestLeaf.name] },
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});
const VIEWS: PluginFacet<P4Principal> = {
	name: "p4-bench-move-views",
	facet: defineFacet((host) => serveWorldViews(host, [ByPlace, Newest])),
};

// The World's part of each commit, timed around `World.apply`; the World itself kept for the report.
const applies: number[] = [];
let engine: World | undefined;
const apply = World.prototype.apply;
mock.method(World.prototype, "apply", function timed(this: World, commit: CommitChanges) {
	engine ??= this;
	const started = performance.now();
	apply.call(this, commit);
	applies.push(performance.now() - started);
});

const w = await world(context, [VIEWS], { recording: "none" });
const store = await w.host.get(ThingsStore, {}, context);
const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
const plain = (parent: string, name: string) =>
	store.makeWorkspace({ kind: "things.plain", workspace: parent, name, input: {}, by: BY }, context);
const person = (name: string) => store.createPerson({ name, madeBy: BY }, context);
const putIn = (workspace: string, person: string) =>
	store.putParty({ workspace, party: { kind: "person", person }, source: BY }, context);
const org = await plain(pi, "Org");
const codingA = await plain(org, "Coding A");
const codingB = await plain(org, "Coding B");
const elsewhere = await plain(org, "Elsewhere");
const project = await plain(codingA, "Project");
const maker = await person("Maker");
await putIn(project, maker);
const member = await person("Member");
await putIn(org, member);
// Things the agents below get from each Coding (a Coding's logins and machines).
const lostThings: string[] = [];
for (let i = 0; i < 5; i++) {
	lostThings.push(
		await store.make({ kind: Board.name, workspace: codingA, name: `A tool ${i}`, input: {}, by: BY }, context),
	);
}
for (let i = 0; i < 3; i++) {
	await store.make({ kind: Board.name, workspace: codingB, name: `B tool ${i}`, input: {}, by: BY }, context);
}

/** A session in `where` made by the maker, its agent put in, a board linked there. */
async function session(where: string, name: string): Promise<{ id: string; board: string }> {
	const by: Source = { kind: "person", person: maker };
	const id = await store.makeWorkspace({ kind: TestLeaf.name, workspace: where, name, input: {}, by }, context);
	await store.putParty({ workspace: id, party: { kind: "agent", session: id }, source: BY }, context);
	const board = await store.make({ kind: Board.name, workspace: id, name: `${name} board`, input: {}, by }, context);
	return { id, board };
}

const sessions: { id: string; board: string }[] = [];
for (let i = 0; i < SESSIONS; i++) sessions.push(await session(project, `s${String(i).padStart(5, "0")}`));
for (let i = 0; i < ARCHIVED; i++) {
	const { id } = await session(project, `a${String(i).padStart(5, "0")}`);
	await store.setArchived({ parent: project, thing: id, archived: true }, context);
}
// A group Coding A manages, used in the project and in some sessions: outside its manager's subtree once moved.
const group = await store.makeWorkspaceGroup({ workspace: codingA, name: "Reviewers", source: BY }, context);
const groupParty = { kind: "group", group } as const;
await store.putParty({ workspace: project, party: groupParty, source: BY }, context);
for (const { id, board } of sessions.slice(0, GROUP_SESSIONS)) {
	await store.putParty({ workspace: id, party: groupParty, source: BY }, context);
	await store.setTick({ workspace: id, thing: board, party: groupParty, tick: "write", gives: true }, context);
}
await store.createInvite({ workspace: project, name: "Reviewer", role: "member", group, by: BY }, context);
const reporter = await session(elsewhere, "reporter");
const tables = ["workspaces", "things", "links", "workspace-members", "switches", "ticks", "marks"];
const rows = tables.map((table) => `${table} ${w.rows(table).length}`).join(", ");
console.log(`move: seeded ${sessions.length} live and ${ARCHIVED} archived sessions: ${rows}`);

/**
 * Moves the project to the other Coding (`round` even: to B), a report queued behind: the move's answer, the World's
 * part of its commit, the report's wait, and the group uses it removed.
 */
async function move(round: number) {
	const to = round % 2 === 0 ? codingB : codingA;
	const parent = round % 2 === 0 ? codingA : codingB;
	const appliedBefore = applies.length;
	const started = performance.now();
	const write = store.moveWorkspace({ parent, workspace: project, to }, context);
	const report = store
		.setFacts({ row: reporter.id, kind: TestLeaf.name, touchedAt: Date.now() }, context)
		.then(() => performance.now() - started);
	const removed = await write;
	const commit = performance.now() - started;
	return { commit, world: applies[appliedBefore]!, report: await report, removed, to };
}

// The move without lists open; the first removes the group's uses.
const commits: number[] = [];
const worlds: number[] = [];
const reports: number[] = [];
let round = 0;
for (; round < ROUNDS; round++) {
	const moved = await move(round);
	if (round === 0) {
		const { members, ticks, invites } = moved.removed;
		console.log(`move: the first move removed ${members} put-ins, ${ticks} tick rows, ${invites} invites`);
		results.time("the largest project moved, removing its group uses: to the write's answer", [moved.commit]);
		results.time("the largest project moved, removing its group uses: the World's part", [moved.world]);
		continue;
	}
	commits.push(moved.commit);
	worlds.push(moved.world);
	reports.push(moved.report);
}
results.time("the largest project moved: to the write's answer", commits);
results.time("the largest project moved: the World's part of its commit", worlds);
results.time("the largest project moved: a report queued behind it", reports);
const pathsMoved = w.rows("workspaces").filter((row) => String(row.pathText).includes(`${project}/`)).length;
results.count("the largest project moved: lines rewritten (live and archived)", [pathsMoved]);

// The pre-move report: the lost set from the World, then the choices naming those things. The stand-in index: two
// choices per live session naming Coding A's first two things (a machine, a login), 20,000 more naming them from
// sessions elsewhere (Coding A's other projects: not in this World, so the subtree filter drops them), 50,000 naming
// other things; one index by the thing, one by the session (the per-session read).
const dir = mkdtempSync(join(tmpdir(), "p4-move-bench-"));
const db = new DatabaseSync(join(dir, "choices.sqlite"));
db.exec("PRAGMA journal_mode = WAL");
db.exec(
	"CREATE TABLE choices (session TEXT NOT NULL, what TEXT NOT NULL, thing TEXT NOT NULL, PRIMARY KEY (session, what))",
);
db.exec("CREATE INDEX by_thing ON choices (thing, session)");
const insert = db.prepare("INSERT INTO choices (session, what, thing) VALUES (?, ?, ?)");
db.exec("BEGIN");
for (const { id } of sessions) {
	insert.run(id, "location", lostThings[0]!);
	insert.run(id, "model", lostThings[1]!);
}
for (let i = 0; i < 20_000; i++)
	insert.run(`other-session-${i}`, i % 2 === 0 ? "location" : "model", lostThings[i % 2]!);
for (let i = 0; i < 50_000; i++) insert.run(`noise-${i}`, "location", `thing-${i % 500}`);
db.exec("COMMIT");
const byThing = db.prepare("SELECT session, what FROM choices WHERE thing = ?");
const bySession = db.prepare("SELECT what, thing FROM choices WHERE session = ?");

// The project is under Coding A again (an even number of moves): the report asks for a move to B.
const theWorld = engine!;
const losses: number[] = [];
const viaThing: number[] = [];
const viaSessions: number[] = [];
let lost = 0;
let named = 0;
for (let i = 0; i < ROUNDS; i++) {
	const started = performance.now();
	const found = moveLosses(theWorld.listReads(), { parent: codingA, workspace: project, to: codingB });
	losses.push(performance.now() - started);
	lost = found.things.length;
	const from = theWorld.c.workspaces.get({ workspace: project })!.pathText;
	const lostSet = new Set(found.things);
	const indexed = performance.now();
	const counts = new Map<string, number>();
	for (const thing of found.things) {
		for (const row of byThing.iterate(thing) as Iterable<{ session: string; what: string }>) {
			if (theWorld.c.workspaces.get({ workspace: row.session })?.pathText.startsWith(from) !== true) continue;
			const key = `${thing} ${row.what}`;
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
	}
	viaThing.push(performance.now() - indexed);
	named = [...counts.values()].reduce((a, b) => a + b, 0);
	const walked = performance.now();
	let perSession = 0;
	for (const line of theWorld.c.workspaces.index("under").get(from).values()) {
		for (const row of bySession.iterate(line.workspace) as Iterable<{ what: string; thing: string }>) {
			if (lostSet.has(row.thing)) perSession++;
		}
	}
	viaSessions.push(performance.now() - walked);
	if (perSession !== named) throw new Error(`move: the two reads disagree: ${perSession} against ${named}`);
}
console.log(`move: the report found ${lost} lost things and ${named} choices naming them under the project`);
results.time("the pre-move report: the lost set (two World answers)", losses);
results.time("the pre-move report: the choices naming them, by the thing's index", viaThing);
results.time("the pre-move report: the choices naming them, by each session's key", viaSessions);
results.count("the pre-move report: lost things", [lost]);
results.count("the pre-move report: choices naming them", [named]);
db.close();
rmSync(dir, { recursive: true, force: true });

// With lists open: the member's children list of the project, the member's view of every session under the Org by
// where, and 50 people's small views elsewhere (each a workspace of 10 sessions of their own).
const unrelated: { person: string; workspace: string }[] = [];
for (let i = 0; i < UNRELATED; i++) {
	const workspace = await plain(elsewhere, `Team ${i}`);
	const id = await person(`Person ${i}`);
	await putIn(workspace, id);
	for (let s = 0; s < 10; s++) await session(workspace, `t${i}-${s}`);
	unrelated.push({ person: id, workspace });
}
const open: number[] = [];
const openWorlds: number[] = [];
const shown: number[] = [];
let refills = 0;
// The 50 people's views, each held until the member's rounds end.
const releases: (() => void)[] = [];
let ready!: () => void;
const allReady = new Promise<void>((resolve) => {
	ready = resolve;
});
const held = unrelated.map(({ person: id, workspace }) =>
	w.host.root(
		async (ctx) => {
			const list = await ctx.get(ViewList, { view: "screen", worldView: Newest.name, scope: workspace });
			(await list.list.watch(ctx)).start(async () => {});
			await until(list.list, (value) => value !== undefined, ctx);
			await new Promise<void>((release) => {
				releases.push(release);
				if (releases.length === unrelated.length) ready();
			});
		},
		context,
		{ principal: { kind: "person", id, name: id } },
	),
);
if (unrelated.length > 0) await allReady;
const principal: P4Principal = { kind: "person", id: member, name: "Member" };
await w.host.root(
	async (ctx) => {
		const children = await ctx.get(ChildrenList, { view: "kids", workspace: project, kinds: "", archived: false });
		(await children.list.watch(ctx)).start(async () => {});
		await until(children.list, (list) => list !== undefined && list.rows.length > 0, ctx);
		const byPlace = await ctx.get(ViewList, { view: "rail", worldView: ByPlace.name, scope: org });
		(await byPlace.list.watch(ctx)).start(async () => {});
		await until(byPlace.list, (list) => list !== undefined && list.rows.length > 0, ctx);
		for (let i = 0; i < ROUNDS; i++, round++) {
			const toB = round % 2 === 0;
			const [place, left] = toB ? ["coding b", "coding a"] : ["coding a", "coding b"];
			const appliedBefore = applies.length;
			const started = performance.now();
			await store.moveWorkspace(
				{ parent: toB ? codingA : codingB, workspace: project, to: toB ? codingB : codingA },
				context,
			);
			open.push(performance.now() - started);
			openWorlds.push(applies[appliedBefore]!);
			// Every row's place changed, so a paged window's kept end (an order position) may now lie before every row:
			// the window is told empty with more after, and a page asks for its next page, as for a container's rename.
			for (;;) {
				const { rows, moreAfter } = byPlace.list.value;
				if (rows.some((row) => row.g.includes(place)) && !rows.some((row) => row.g.includes(left))) break;
				if (rows.length === 0 && moreAfter) {
					refills++;
					await byPlace.more(ctx);
				} else await until(byPlace.list, (list) => list.rows !== rows, ctx);
			}
			shown.push(performance.now() - started);
		}
	},
	context,
	{ principal },
);
for (const release of releases) release();
await Promise.all(held);
results.time("the largest project moved with lists open: to the write's answer", open);
results.time("the largest project moved with lists open: the World's part of its commit", openWorlds);
results.time("the largest project moved with lists open: until the member's by-place view shows it", shown);
results.count("the largest project moved with lists open: the by-place view's pages asked again (told empty)", [
	refills,
]);
await w.close(context);
await results.write();
