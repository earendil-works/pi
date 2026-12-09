// Moving a workspace (ERNDL-1343; target §8, "Moving a workspace"): the proof's largest project, 10,188 live sessions
// (300 in a quick run) and 512 archived ones (16), made as the archive bench makes them (a person's session, its agent
// given a role, a board made there), moved between two Codings under one Org and back. Coding A holds five boards
// (stand-ins for its logins and machines, which its sessions' agents get), Coding B three; a group Coding A manages is
// given a role in the project and in 100 sessions with a row on a board each, and one invite joins it: the first move
// removes those uses.
// The sessions plugin is loaded beside, its store holding the stored choices a move's report counts: each live
// session's location on Coding A's first board and its model of the second (as its agent thing's row), 20,000 more
// naming them from sessions elsewhere and 50,000 naming other things.
// Measured, as the move's write answers (its commit, the World following it inside):
// - the move end to end, the World's part of its commit (`World.apply`, timed around it), a report queued behind it;
// - the pre-move report through the real contributions (`moveReport`: two World answers, then the sessions plugin's
//   choices, the cheaper read taken; budget 100 ms at the largest scale), its lost set alone, and the sessions
//   plugin's two reads each (by the thing, by the subtree's sessions);
// - the World's part with 200 sessions' workers holding `Gives` below the project, and with 50 presence askers (a
//   person's `Locate` at a session below, an inert path above);
// - with lists open, what they see: a member's children list of the project, a member's Selection of every session
//   under the Org grouped by where (its first row shows the new place once the move is told), and 50 people's small
//   views elsewhere, which a move doesn't reach (budget for the World's part: 40 ms);
// - counted, on a world of its own that records telemetry (1,000 sessions; 100 quick): the query runs a move adds when
//   1,000 `Workspace` objects below it are held (budget 0: a held `Workspace` reads its line from the World's cache).
// Run from apps/p4 with Node 24+, through heavy.sh bench:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/move.ts

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock } from "node:test";
import {
	AgentKind,
	type CommitChanges,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	epochNow,
	Locate,
	MachineV1,
	ModelProviderV1,
	type P4Principal,
	type PersonId,
	type PluginFacet,
	plugin,
	type Reference,
	SelectionList,
	type SessionId,
	type ThingId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ServerRuntime, type SubtreeSessions, serveSelections, WorkerRunners } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { sessionChoices } from "../plugins/sessions/references.ts";
import sessionsFacet from "../plugins/sessions/server.ts";
import { AgentStore } from "../plugins/sessions/store.ts";
import { Gives, ThingsStore } from "../plugins/things/contract.server.ts";
import type { Source } from "../plugins/things/contract.ts";
import { callerKeyOf, sessionOf } from "../plugins/things/contract.ts";
import { NOT_ASKED } from "../plugins/things/locate.ts";
import { moveLosses } from "../plugins/things/move-report.ts";
import { NO_PARENT } from "../plugins/things/tables.ts";
import { Board, TestLeaf } from "../plugins/things/test/kinds.ts";
import { type World as TestWorld, world } from "../plugins/things/test/world.ts";
import { subtreeOf } from "../plugins/things/thing-references.ts";
import { World } from "../plugins/things/world.ts";
import { benchResults } from "./support/result.ts";

const benchPlugin = plugin("bench");

const results = benchResults("move");
const SESSIONS = results.runs(10_188, 300);
const ARCHIVED = results.runs(512, 16);
const ROUNDS = results.runs(6, 2);
const UNRELATED = results.runs(50, 5);
const WORKERS = results.runs(200, 20);
const ASKERS = results.runs(50, 5);
const ELSEWHERE_CHOICES = results.runs(20_000, 600);
const NOISE_CHOICES = results.runs(50_000, 1_500);
const HELD = results.runs(1_000, 100);
const GROUP_SESSIONS = Math.min(100, SESSIONS);
const BY: Source = { kind: "plugin", plugin: ids.plugin("bench") };

/** Every session under a workspace grouped by where it is, by name: a sidebar's view across projects. */
const ByPlace = benchPlugin.selection("by-place", {
	kinds: [TestLeaf],
	depth: "below",
	group: "where",
	sort: [{ by: "name", dir: "asc" }],
});
/** The sessions right in a workspace, newest first. */
const Newest = benchPlugin.selection("newest", {
	kinds: [TestLeaf],
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});
const VIEWS: PluginFacet<P4Principal> = {
	name: "p4-bench-move-views",
	facet: defineFacet((host) => serveSelections(host, [ByPlace, Newest])),
};

// The sessions plugin's base parts: a work root of the bench's own, no worker current, no runner (its start pass
// waits).
const workRoot = await mkdtemp(join(tmpdir(), "p4-move-bench-"));
const BASE: PluginFacet<P4Principal> = {
	name: "pi.server",
	facet: defineFacet((facet) => {
		facet.serve(ServerRuntime, {
			compose: () =>
				({
					machine: { user: "ann", hostname: "bench" },
					workRoot,
					currentWorker: () => undefined,
				}) as unknown as ServerRuntime,
		});
		facet.serve(WorkerRunners, { compose: () => undefined });
	}),
};
const SESSIONS_PLUGIN: PluginFacet<P4Principal> = { name: "pi.sessions", facet: sessionsFacet };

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

/** A tree as the move's phases read it: an Org with two Codings, a project under Coding A with its sessions. */
type Tree = {
	readonly w: TestWorld;
	readonly store: Reference<typeof ThingsStore>;
	readonly org: WorkspaceId;
	readonly codingA: WorkspaceId;
	readonly codingB: WorkspaceId;
	readonly elsewhere: WorkspaceId;
	readonly project: WorkspaceId;
	readonly maker: PersonId;
	readonly member: PersonId;
	readonly lostThings: readonly ThingId[];
	readonly sessions: readonly { readonly id: SessionId; readonly board: ThingId }[];
	session(where: WorkspaceId, name: string): Promise<{ id: SessionId; board: ThingId }>;
	plain(parent: WorkspaceId, name: string): Promise<WorkspaceId>;
	person(name: string): Promise<PersonId>;
	putIn(workspace: WorkspaceId, person: PersonId): Promise<unknown>;
};

/** Plants the tree with `count` live sessions and `archived` archived ones on `w`. */
async function plant(w: TestWorld, count: number, archived: number): Promise<Tree> {
	const store = await w.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const plain = (parent: WorkspaceId, name: string) =>
		store.makeWorkspace({ kind: ids.kind("pi.things.plain"), workspace: parent, name, input: {}, by: BY }, context);
	const person = (name: string) => store.createPerson({ name, madeBy: BY }, context);
	const putIn = (workspace: WorkspaceId, id: PersonId) =>
		store.setRole({ workspace, party: { kind: "person", person: id }, role: "editor", source: BY, by: BY }, context);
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
	const lostThings: ThingId[] = [];
	for (let i = 0; i < 5; i++) {
		const name = `A tool ${i}`;
		lostThings.push(await store.make({ kind: Board.name, workspace: codingA, name, input: {}, by: BY }, context));
	}
	for (let i = 0; i < 3; i++) {
		await store.make({ kind: Board.name, workspace: codingB, name: `B tool ${i}`, input: {}, by: BY }, context);
	}
	/** A session in `where` made by the maker, its agent put in, a board linked there. */
	const session = async (where: WorkspaceId, name: string) => {
		const by: Source = { kind: "person", person: maker };
		const id = sessionOf(
			await store.makeWorkspace({ kind: TestLeaf.name, workspace: where, name, input: {}, by }, context),
		);
		await store.setRole(
			{ workspace: id, party: { kind: "agent", session: id }, role: "editor", source: BY, by: BY },
			context,
		);
		const board = await store.make(
			{ kind: Board.name, workspace: id, name: `${name} board`, input: {}, by },
			context,
		);
		return { id, board };
	};
	const sessions: { id: SessionId; board: ThingId }[] = [];
	for (let i = 0; i < count; i++) sessions.push(await session(project, `s${String(i).padStart(5, "0")}`));
	for (let i = 0; i < archived; i++) {
		const { id } = await session(project, `a${String(i).padStart(5, "0")}`);
		await store.setArchived({ parent: project, workspace: id, archived: true }, context);
	}
	return {
		w,
		store,
		org,
		codingA,
		codingB,
		elsewhere,
		project,
		maker,
		member,
		lostThings,
		sessions,
		session,
		plain,
		person,
		putIn,
	};
}

const w = await world(context, [VIEWS, BASE, SESSIONS_PLUGIN], { recording: "none" });
const tree = await plant(w, SESSIONS, ARCHIVED);
const { store, org, codingA, codingB, elsewhere, project, member, lostThings, sessions } = tree;
// A group Coding A manages, used in the project and in some sessions: outside its manager's subtree once moved.
const group = await store.makeWorkspaceGroup({ workspace: codingA, name: "Reviewers" }, context);
const groupParty = { kind: "group", group } as const;
await store.setRole({ workspace: project, party: groupParty, role: "editor", source: BY, by: BY }, context);
for (const { id, board } of sessions.slice(0, GROUP_SESSIONS)) {
	await store.setRole({ workspace: id, party: groupParty, role: "editor", source: BY, by: BY }, context);
	await store.setRole(
		{ workspace: id, thing: board, party: groupParty, role: "participant", source: BY, by: BY },
		context,
	);
}
await store.createInvite({ workspace: project, note: "Reviewer", role: "editor", group, by: BY }, context);
const reporter = await tree.session(elsewhere, "reporter");
// The stored choices: each live session's agent thing names Coding A's first two boards (location, model); more name
// them from sessions this World doesn't hold, more name other things.
const agents = await w.host.get(AgentStore, {}, context);
/**
 * An agent thing's row for session `session`, its location on thing `machine`, its model of thing `provider` (boards
 * here, named as a machine and a provider: what a move's report counts is the column naming them).
 */
const choice = (agentThing: string, session: SessionId, machine: ThingId, provider: ThingId) =>
	agents.insert(
		{
			agentThing: ids.thing(agentThing, AgentKind),
			session,
			model: { provider: ids.thing(provider, ModelProviderV1), model: ids.model("m"), thinking: "off" },
			location: { kind: "at", location: { machine: ids.thing(machine, MachineV1), folder: ids.folder("/work") } },
		},
		context,
	);
for (const { id } of sessions) await choice(`agent-${id}`, id, lostThings[0]!, lostThings[1]!);
for (let i = 0; i < ELSEWHERE_CHOICES; i++)
	await choice(`other-${i}`, ids.session(`other-session-${i}`), lostThings[0]!, ids.thing("p"));
for (let i = 0; i < NOISE_CHOICES; i++)
	await choice(`noise-${i}`, ids.session(`noise-session-${i}`), ids.thing(`thing-${i % 500}`), ids.thing("p"));
const tables = ["workspaces", "things", "links", "roles", "switches", "marks"];
const rows = tables.map((table) => `${table} ${w.rows(table).length}`).join(", ");
console.log(`move: seeded ${sessions.length} live and ${ARCHIVED} archived sessions: ${rows}`);

let round = 0;
/** The parent and destination of the next move: to B on an even round, back to A on an odd one. */
const nextMove = () =>
	round % 2 === 0
		? { parent: codingA, to: codingB, place: "coding b" }
		: { parent: codingB, to: codingA, place: "coding a" };

/**
 * Moves the project to the other Coding, a report queued behind: the move's answer, the World's part of its commit,
 * the report's wait, and the group uses it removed.
 */
async function move() {
	const { parent, to } = nextMove();
	round++;
	const appliedBefore = applies.length;
	const started = performance.now();
	const write = store.moveWorkspace({ parent, workspace: project, to }, context);
	const report = store
		.setFacts({ row: reporter.id, kind: TestLeaf.name, touchedAt: epochNow() }, context)
		.then(() => performance.now() - started);
	const removed = await write;
	const commit = performance.now() - started;
	return { commit, world: applies[appliedBefore]!, report: await report, removed };
}

// The move without lists open; the first removes the group's uses.
const commits: number[] = [];
const worlds: number[] = [];
const reports: number[] = [];
for (let i = 0; i < ROUNDS; i++) {
	const moved = await move();
	if (i === 0) {
		const { roles, invites } = moved.removed;
		console.log(`move: the first move removed ${roles} role rows, ${invites} invites`);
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

// The pre-move report, the project under Coding A again (an even number of moves), for a move to B: through the real
// contributions, then its parts alone.
const theWorld = engine!;
const fullReports: number[] = [];
const losses: number[] = [];
const viaThing: number[] = [];
const viaSessions: number[] = [];
let lost = 0;
let named = 0;
// More workspace ids than choices can name the lost things (each live session's two and those elsewhere), none a real
// session: the subtree weighed with them takes the read by the thing.
const padding = Array.from({ length: 2 * SESSIONS + ELSEWHERE_CHOICES + 1 }, (_, i) =>
	ids.workspace(`bench-padding-${i}`),
);
for (let i = 0; i < ROUNDS; i++) {
	const started = performance.now();
	const report = await store.moveReport({ parent: codingA, workspace: project, to: codingB }, context);
	fullReports.push(performance.now() - started);
	named = report.choices.reduce((sum, { count }) => sum + count, 0);
	const before = performance.now();
	const found = moveLosses(theWorld.listReads(), { workspace: project, to: codingB });
	losses.push(performance.now() - before);
	lost = found.things.length;
	const under = subtreeOf(theWorld.c, project);
	// The same subtree weighed as larger than every choice naming the things: the read by the thing is taken.
	const weighed: SubtreeSessions = { ...under, workspaces: new Set([...under.workspaces, ...padding]) };
	for (const [samples, subtree] of [
		[viaThing, weighed],
		[viaSessions, under],
	] as const) {
		const read = performance.now();
		const counts = await w.host.root((ctx) => sessionChoices(found.things, subtree, ctx), context);
		samples.push(performance.now() - read);
		const total = counts.reduce((sum, { count }) => sum + count, 0);
		if (total !== named) throw new Error(`move: a read counted ${total} choices, the report ${named}`);
	}
}
console.log(`move: the report found ${lost} lost things and ${named} choices naming them under the project`);
results.time("the pre-move report: to its answer, through the real contributions", fullReports, { budget: 100 });
results.time("the pre-move report: the lost set (two World answers)", losses);
results.time("the pre-move report: the sessions' choices naming them, by the thing's index", viaThing);
results.time("the pre-move report: the sessions' choices naming them, by each session's key", viaSessions);
results.count("the pre-move report: lost things", [lost]);
results.count("the pre-move report: choices naming them", [named]);

/** The World's part of `ROUNDS` moves of the project, while `held` holds what it holds; released after. */
async function heldMoves(hold: () => Promise<() => void>): Promise<number[]> {
	const release = await hold();
	const parts: number[] = [];
	try {
		for (let i = 0; i < ROUNDS; i++) parts.push((await move()).world);
	} finally {
		release();
	}
	return parts;
}

// Sessions' workers: each holds `Gives` at its session as its worker, asked again in the move's commit.
const workerParts = await heldMoves(async () => {
	const gives = await Promise.all(
		sessions
			.slice(0, WORKERS)
			.map(({ id }) =>
				w.host.get(Gives, { workspace: id, callerKey: callerKeyOf({ kind: "agent", session: id }) }, context),
			),
	);
	return () => {
		for (const ref of gives) ref.release();
	};
});
results.time("the largest project moved with 200 workers' Gives held below: the World's part", workerParts);

// Presence askers: people present at a session below each, their path through the project inert, held by `Locate`.
const askers: { id: PersonId; session: SessionId }[] = [];
for (let i = 0; i < ASKERS; i++) {
	const id = await tree.person(`Asker ${i}`);
	await tree.putIn(sessions[i]!.id, id);
	askers.push({ id, session: sessions[i]!.id });
}
const askerParts = await heldMoves(async () => {
	const ends: (() => void)[] = [];
	const held = askers.map(
		({ id, session }) =>
			new Promise<void>((ready) => {
				const done = w.host.root(
					async (ctx) => {
						const locate = await ctx.get(Locate, {
							workspace: session,
							...NOT_ASKED,
						});
						ready();
						await new Promise<void>((end) => ends.push(end));
						locate.release();
					},
					context,
					{ principal: { kind: "person", person: id, name: id } },
				);
				void done;
			}),
	);
	await Promise.all(held);
	return () => {
		for (const end of ends) end();
	};
});
results.time("the largest project moved with 50 presence askers held below: the World's part", askerParts);

// With lists open: the member's children list of the project, the member's view of every session under the Org by
// where, and 50 people's small views elsewhere (each a workspace of 10 sessions of their own).
const unrelated: { person: PersonId; workspace: WorkspaceId }[] = [];
for (let i = 0; i < UNRELATED; i++) {
	const workspace = await tree.plain(elsewhere, `Team ${i}`);
	const id = await tree.person(`Person ${i}`);
	await tree.putIn(workspace, id);
	for (let s = 0; s < 10; s++) await tree.session(workspace, `t${i}-${s}`);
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
			const list = await ctx.get(SelectionList, {
				screen: "screen",
				selection: Newest.name,
				workspace,
			});
			(await list.list.watch(ctx)).start(async () => {});
			await until(list.list, (value) => value !== undefined, ctx);
			await new Promise<void>((release) => {
				releases.push(release);
				if (releases.length === unrelated.length) ready();
			});
		},
		context,
		{ principal: { kind: "person", person: id, name: id } },
	),
);
if (unrelated.length > 0) await allReady;
const principal: P4Principal = { kind: "person", person: member, name: "Member" };
await w.host.root(
	async (ctx) => {
		const children = await ctx.get(Workspace, { workspace: project });
		(await children.children.watch(ctx)).start(async () => {});
		await until(children.children, (list) => list !== undefined && list.rows.length > 0, ctx);
		const byPlace = await ctx.get(SelectionList, {
			screen: "rail",
			selection: ByPlace.name,
			workspace: org,
		});
		(await byPlace.list.watch(ctx)).start(async () => {});
		await until(byPlace.list, (list) => list !== undefined && list.rows.length > 0, ctx);
		for (let i = 0; i < ROUNDS; i++) {
			const { place } = nextMove();
			const left = place === "coding b" ? "coding a" : "coding b";
			const started = performance.now();
			const moved = await move();
			open.push(moved.commit);
			openWorlds.push(moved.world);
			// Every row's place changed, so a paged window's kept end (an order position) may now lie before every row:
			// the window is told empty with more after, and the page's paged hook asks for its next page itself.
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
results.time("the largest project moved with lists open: the World's part of its commit", openWorlds, { budget: 40 });
results.time("the largest project moved with lists open: until the member's by-place view shows it", shown);
results.count("the largest project moved with lists open: the by-place view's pages asked again (told empty)", [
	refills,
]);
await w.close(context);

// Counted: the query runs a move adds while `Workspace` objects below it are held, on a world recording telemetry.
const counted = await world(context, [], { recording: "recorded" });
const small = await plant(counted, HELD, 0);
const runsOfMove = async (parent: WorkspaceId, to: WorkspaceId) => {
	const before = counted.count("chord.query.runs");
	await small.store.moveWorkspace({ parent, workspace: small.project, to }, context);
	return counted.count("chord.query.runs") - before;
};
const bare = await runsOfMove(small.codingA, small.codingB);
const holders = await Promise.all(
	small.sessions.map(({ id }) => counted.host.get(Workspace, { workspace: id }, context)),
);
const withHeld = await runsOfMove(small.codingB, small.codingA);
for (const ref of holders) ref.release();
results.count("a move with 1,000 Workspace objects held below: the query runs they add", [withHeld - bare], {
	budget: 0,
});
await counted.close(context);
await rm(workRoot, { recursive: true, force: true });
await results.write();
