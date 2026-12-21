// Sessions in lists (ERNDL-1276; target §20, performance.md): on the sessions server's test host
// with a sidebar plugin's Selections (`plugins/sessions/test/lists-plugin.ts`), a team of 50 persons in Team, a project
// of 500 sessions (100 in a quick run), each answered once, and 9 more projects of 20 sessions never answered; the
// measuring person has read the project's first session up to its answer. Measured:
// - a read mark set by a person reaching their three open lists: a newer answer makes the session unread (in the
//   active sessions under Team), then from `MyMarks.set` until all three show the read: the project's sessions and its
//   level carry the new mark, and the session has left the active sessions;
// - `markOf` over the project's level of 500 rows (a render pass of the rail's expanded project), and what a pass
//   allocates (over 10,000 passes a reading, as `allocatedPerCall` asks).
// Run from apps/roam with Node 26, on an otherwise idle machine:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/session-lists.ts

import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	MyMarks,
	type PiRoamPrincipal,
	SelectionList,
	type SelectionRowKey,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { OwnAgent, type Report } from "../plugins/sessions/own.ts";
import { ActiveSessions, LISTS, ProjectSessions } from "../plugins/sessions/test/lists-plugin.ts";
import { sessionsServer } from "../plugins/sessions/test/sessions.ts";
import { BY } from "../test/things/kind-server.ts";
import { TestArea } from "../test/things/kinds.ts";
import { benchResults } from "./support/result.ts";

const results = benchResults("session-lists");
const ROUNDS = results.runs(20, 5);
const LEVEL = results.runs(500, 100);
const OTHERS = 9;
const SMALL = 20;
const PERSONS = 50;
/** The passes one allocation reading spreads its own cost over. */
const PASSES = 10_000;

const s = await sessionsServer(context, [LISTS], "none");
const area = (parent: WorkspaceId, name: string) =>
	s.n.things.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);
const team = await area(s.n.pi, "Team");
const persons: PiRoamPrincipal[] = [];
for (let i = 0; i < PERSONS; i++) persons.push(await s.n.person(`p${i}`, team));
const project = await area(team, "p0");
const level: SessionId[] = [];
for (let i = 0; i < LEVEL; i++) level.push(ids.session(await s.session(`s${String(i).padStart(4, "0")}`, {}, project)));
for (let p = 1; p <= OTHERS; p++) {
	const other = await area(team, `p${p}`);
	for (let i = 0; i < SMALL; i++) await s.session(`p${p}-s${i}`, {}, other);
}

/** Session `session`'s worker reports its newest answer at `at` (whole reports, `seq` rising per session). */
const seqs = new Map<SessionId, number>();
async function answer(session: SessionId, at: EpochMs): Promise<void> {
	s.current.set(session, s.n.host.incarnation);
	const seq = (seqs.get(session) ?? 0) + 1;
	seqs.set(session, seq);
	const report: Report = {
		kind: "whole",
		seq,
		run: { kind: "idle" },
		busy: 0,
		conversations: [],
		lastMessageAt: at,
		answeredAt: at,
		wakeAt: null,
		active: false,
	};
	await s.n.host.root(
		async (ctx) => void (await (await ctx.get(OwnAgent, { session })).report(report, ctx)),
		context,
		{ principal: { kind: "worker", session } },
	);
}
for (const session of level) await answer(session, ids.epochMs(100));
console.log(`session-lists: seeded ${level.length + OTHERS * SMALL} sessions`);

const reached: number[] = [];
const passes: number[] = [];
/** What the passes answered, summed, so none is optimized away. */
let unread = 0;
await s.n.host.root(
	async (ctx: Ctx<PiRoamPrincipal>) => {
		const active = await ctx.get(SelectionList, {
			screen: "a",
			selection: ActiveSessions.name,
			workspace: team,
		});
		const here = await ctx.get(SelectionList, {
			screen: "b",
			selection: ProjectSessions.name,
			workspace: project,
		});
		const levelRef = await ctx.get(Workspace, { workspace: project });
		for (const list of [active.list, here.list]) (await list.watch(ctx)).start(async () => {});
		(await levelRef.children.watch(ctx)).start(async () => {});
		await until(levelRef.children, (list) => list?.rows.length === LEVEL, ctx);
		const marks = await ctx.get(MyMarks, {});
		const session = level[0]!;
		// Read up to its answer: not unread, so not in the active sessions until a newer answer comes.
		await marks.set({ workspace: session, row: session, mark: ReadAt.name, value: 100 }, ctx);
		const reads = (
			rows: readonly { readonly row: SelectionRowKey; readonly marks: Record<string, unknown> }[],
			at: number,
		) => rows.some((row) => row.row === session && row.marks[ReadAt.name] === at);
		for (let round = 0; round < ROUNDS; round++) {
			// A newer answer: unread, so the session enters the active sessions; then the person reads it, and the mark
			// reaches all three lists.
			const at = ids.epochMs(1000 + round * 10);
			await answer(session, at);
			await until(active.list, (list) => list.rows.some((row) => row.row === session), ctx);
			const started = performance.now();
			await marks.set({ workspace: session, row: session, mark: ReadAt.name, value: at }, ctx);
			await Promise.all([
				until(active.list, (list) => !list.rows.some((row) => row.row === session), ctx),
				until(here.list, (list) => reads(list.rows, at), ctx),
				until(
					levelRef.children,
					(list) => {
						const child = list.rows.find((row) => row.workspace === session);
						return child?.presence.kind === "present" && child.presence.marks[ReadAt.name] === at;
					},
					ctx,
				),
			]);
			reached.push(performance.now() - started);
		}
		const rows = levelRef.children.value.rows;
		for (let round = 0; round < ROUNDS; round++) {
			const started = performance.now();
			for (const row of rows) if (row.presence.kind === "present" && markOf(row.presence) === "unread") unread++;
			passes.push(performance.now() - started);
		}
		const presences = rows.flatMap((row) => (row.presence.kind === "present" ? [row.presence] : []));
		results.allocated(
			`markOf over a level of ${LEVEL} rows: allocated per pass`,
			() => {
				for (const presence of presences) if (markOf(presence) === "unread") unread++;
			},
			PASSES,
		);
	},
	context,
	{ principal: persons[0]! },
);
results.time("a read mark reaching the person's three open lists", reached);
results.time(`markOf over a level of ${LEVEL} rows`, passes);
console.log(`session-lists: markOf answered unread ${unread} times`);

await s.close();
await results.write();
