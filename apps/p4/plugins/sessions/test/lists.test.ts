// Sessions in lists (target §20, "Sessions in lists"; ERNDL-1276), over a real server with the agent thing and a
// sidebar plugin's Selections (`lists-plugin.ts`): a session's row carries its facts and summary, which follow its
// worker's reports live (a report moves it in a `touchedAt` Selection), and no list starts a worker; unread is the
// viewer's read mark (`ReadAt`) before the summary's `answeredAt`, the same in a Selection and a level's children and
// on two screens, never for a session never marked, never from another person's mark; the read mark only rises; a
// person present sees a session's row and activity without a tick on its agent thing, a private session has no row for
// them, and no longer present (people from above hidden) its rows leave live; a mark on a session they aren't present
// in is refused as one that doesn't exist; archived sessions leave every list and come back restored with their facts
// and marks.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	ArchivedList,
	type ChildRow,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	MyMarks,
	type P4Principal,
	ReadAt,
	type Reference,
	type Selection,
	SelectionList,
	type SelectionRow,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { BY } from "../../things/test/kind-server.ts";
import { OwnAgent, type Report, type RunState } from "../contract.ts";
import { ActiveSessions, LISTS, Pinned, ProjectSessions } from "./lists-plugin.ts";
import { asWorker, type SessionsServer, sessionsServer } from "./sessions.ts";

let s: SessionsServer;
let team: WorkspaceId;
let project: WorkspaceId;

beforeEach(async () => {
	s = await sessionsServer(context, [LISTS]);
	team = await plain(s.n.pi, "Team");
	project = await plain(team, "p3");
});

afterEach(() => s.close());

/** A plain workspace named `name` right below `parent`. */
function plain(parent: WorkspaceId, name: string): Promise<WorkspaceId> {
	return s.n.things.makeWorkspace(
		{ kind: ids.kind("things.plain"), workspace: parent, name, input: {}, by: BY },
		context,
	);
}

/** Each session's last report's number. */
const seqs = new Map<SessionId, number>();

/** What a session's worker reports: its newest message, its newest answer, its run and busy conversations. */
type Activity = {
	readonly lastMessageAt: number;
	readonly answeredAt: number;
	readonly run?: RunState;
	readonly busy?: number;
};

/** Session `session`'s current worker reports `activity` (applied: its facts published before it answers). */
async function report(session: SessionId, { lastMessageAt, answeredAt, run = { kind: "idle" }, busy = 0 }: Activity) {
	s.current.set(session, s.n.host.incarnation);
	const seq = (seqs.get(session) ?? 0) + 1;
	seqs.set(session, seq);
	await asWorker(
		s,
		session,
		async (ctx) => {
			const own = await ctx.get(OwnAgent, { session });
			const report: Report = {
				kind: "whole",
				seq,
				run,
				busy,
				conversations: [],
				lastMessageAt: ids.epochMs(lastMessageAt),
				answeredAt: ids.epochMs(answeredAt),
				wakeAt: null,
			};
			assert.deepEqual(await own.report(report, ctx), { kind: "applied" });
		},
		context,
	);
}

/** Runs `fn` as `principal`. */
function as<T>(principal: P4Principal, fn: (ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
	return s.n.host.root(fn, context, { principal });
}

/** Selection `selection` under `scope` held on screen `screen`, its list followed. */
async function selection(ctx: Ctx<P4Principal>, selection: Selection, scope: WorkspaceId, screen = "screen") {
	const ref = await ctx.get(
		SelectionList,
		{ screen, selection: selection.name, scope, since: ids.epochMs(0) },
		{ readyTimeout: 500 },
	);
	(await ref.list.watch(ctx)).start(async () => {});
	await until(ref.list, (list) => list !== undefined, within("the first page", ctx));
	return ref;
}

/** `workspace`'s children held, followed. */
async function children(ctx: Ctx<P4Principal>, workspace: WorkspaceId) {
	const ref = await ctx.get(Workspace, { workspace }, { readyTimeout: 500 });
	(await ref.children.watch(ctx)).start(async () => {});
	await until(ref.children, (list) => list !== undefined, within("the children", ctx));
	return ref;
}

/** Waits until `ref`'s rows satisfy `ok`; its rows then. */
function rowsOf(
	ref: Reference<typeof SelectionList>,
	ok: (rows: readonly SelectionRow[]) => boolean,
	ctx: Ctx<P4Principal>,
	what = "the rows",
): Promise<readonly SelectionRow[]> {
	return until(ref.list, (list) => ok(list.rows), within(what, ctx)).then((list) => list.rows);
}

/** Waits until `ref`'s child `workspace` satisfies `ok`; that child then. */
async function childOf(
	ref: Reference<typeof Workspace>,
	workspace: WorkspaceId,
	ok: (row: ChildRow | undefined) => boolean,
	ctx: Ctx<P4Principal>,
): Promise<ChildRow | undefined> {
	const list = await until(
		ref.children,
		(now) => ok(now.rows.find((row) => row.workspace === workspace)),
		within(workspace, ctx),
	);
	return list.rows.find((row) => row.workspace === workspace);
}

/** The rows' keys, in order. */
const rowKeys = (rows: readonly SelectionRow[]) => rows.map(({ row }) => row);

/** Sets the caller's read mark on session `session` to `value`. */
async function read(ctx: Ctx<P4Principal>, session: SessionId, value: number): Promise<void> {
	const marks = await ctx.get(MyMarks, {}, { readyTimeout: 500 });
	await marks.set({ workspace: session, row: session, mark: ReadAt.name, value: ids.epochMs(value) }, ctx);
}

/** A present child's facts, summary and marks. */
function presence(row: ChildRow | undefined) {
	assert.equal(row?.presence.kind, "present");
	return row.presence.kind === "present" ? row.presence : assert.fail("present");
}

describe("a session's row", () => {
	it("carries its facts and summary, live: a report moves it up; no list starts a worker", async () => {
		const leo = await s.n.person("Leo", team);
		const [a, b] = [await s.session("A", {}, project), await s.session("B", {}, project)];
		await report(a, { lastMessageAt: 100, answeredAt: 100 });
		await report(b, { lastMessageAt: 200, answeredAt: 200 });
		const starts = s.starts.length;
		await as(leo, async (ctx) => {
			const here = await selection(ctx, ProjectSessions, project);
			const level = await children(ctx, project);
			assert.deepEqual(rowKeys(await rowsOf(here, (rows) => rows.length === 2, ctx)), [b, a]);
			await report(a, { lastMessageAt: 300, answeredAt: 200, run: { kind: "busy" }, busy: 1 });
			const [top] = await rowsOf(here, (rows) => rows[0]?.row === a, ctx, "A on top");
			assert.deepEqual(
				[top?.touchedAt, top?.attention, top?.summary],
				[300, "working", { run: "busy", busy: 1, answeredAt: 200 }],
			);
			const child = presence(
				await childOf(level, a, (row) => row?.presence.kind === "present" && row.presence.touchedAt === 300, ctx),
			);
			assert.equal(child.attention, "working");
			await report(a, {
				lastMessageAt: 310,
				answeredAt: 310,
				run: { kind: "failed", reason: "model_error", detail: "the words" },
			});
			const [failed] = await rowsOf(here, (rows) => rows[0]?.attention === "failed", ctx, "A failed");
			// The reason, never the failure's detail.
			assert.deepEqual(failed?.summary, { run: "failed", reason: "model_error", busy: 0, answeredAt: 310 });
		});
		assert.equal(s.starts.length, starts);
	});
});

describe("unread", () => {
	it("is the read mark before the newest answer, in a Selection and a level, on two screens", async () => {
		const leo = await s.n.person("Leo", team);
		const ann = await s.n.person("Ann", team);
		const notes = await s.session("Release notes", {}, project);
		await report(notes, { lastMessageAt: 900, answeredAt: 900 });
		await as(leo, async (ctx) => {
			const phone = await selection(ctx, ActiveSessions, team, "phone");
			const desk = await selection(ctx, ActiveSessions, team, "desk");
			const level = await children(ctx, project);
			// Never marked: not unread, though answered.
			assert.deepEqual([rowKeys(phone.list.value.rows), rowKeys(desk.list.value.rows)], [[], []]);
			await read(ctx, notes, 900);
			assert.equal(
				presence(
					await childOf(
						level,
						notes,
						(row) => row?.presence.kind === "present" && row.presence.marks[ReadAt.name] === 900,
						ctx,
					),
				).marks[ReadAt.name],
				900,
			);
			// A newer answer: unread for Leo on both screens, the level's row with his mark and the answer.
			await report(notes, { lastMessageAt: 1200, answeredAt: 1200 });
			for (const screen of [phone, desk]) {
				const [row] = await rowsOf(screen, (rows) => rows.length === 1, ctx, "unread");
				assert.deepEqual([row?.row, row?.marks[ReadAt.name], row?.summary?.answeredAt], [notes, 900, 1200]);
			}
			const child = presence(
				await childOf(
					level,
					notes,
					(row) => row?.presence.kind === "present" && row.presence.summary?.answeredAt === 1200,
					ctx,
				),
			);
			assert.deepEqual([child.marks[ReadAt.name], child.summary?.answeredAt], [900, 1200]);
			// Ann's lists know nothing of Leo's mark: never marked, the session isn't unread for her.
			await as(ann, async (inner) => {
				const hers = await selection(inner, ActiveSessions, team);
				assert.deepEqual(rowKeys(hers.list.value.rows), []);
				await read(inner, notes, 1200);
			});
			assert.deepEqual(rowKeys(phone.list.value.rows), [notes]);
			// Read up to the answer: it leaves both screens; the level's row carries the new mark.
			await read(ctx, notes, 1200);
			for (const screen of [phone, desk]) await rowsOf(screen, (rows) => rows.length === 0, ctx, "read");
			await childOf(
				level,
				notes,
				(row) => row?.presence.kind === "present" && row.presence.marks[ReadAt.name] === 1200,
				ctx,
			);
		});
	});

	it("only rises: a stale screen's lower mark is refused, the newer one kept", async () => {
		const leo = await s.n.person("Leo", team);
		const notes = await s.session("Release notes", {}, project);
		await report(notes, { lastMessageAt: 1200, answeredAt: 1200 });
		await as(leo, async (ctx) => {
			await read(ctx, notes, 1200);
			// Refused with its own message key, which callers tell apart from any other refusal.
			await assert.rejects(
				read(ctx, notes, 900),
				(error) =>
					isChordError(error, "invalid") &&
					(error.details as { message?: { key?: string } } | undefined)?.message?.key === "markBelow",
			);
			const level = await children(ctx, project);
			assert.equal(presence(await childOf(level, notes, (row) => row !== undefined, ctx)).marks[ReadAt.name], 1200);
		});
	});

	it("lives beside the sidebar's own marks: a pinned session is active for its viewer only", async () => {
		const leo = await s.n.person("Leo", team);
		const notes = await s.session("Release notes", {}, project);
		await as(leo, async (ctx) => {
			const active = await selection(ctx, ActiveSessions, team);
			const marks = await ctx.get(MyMarks, {}, { readyTimeout: 500 });
			await marks.set({ workspace: notes, row: notes, mark: Pinned.name, value: true }, ctx);
			const [row] = await rowsOf(active, (rows) => rows.length === 1, ctx, "pinned");
			assert.deepEqual(row?.marks, { [Pinned.name]: true });
		});
	});
});

describe("who sees a session's row", () => {
	it("anyone present, with its activity and no tick needed; no row for a private one; leaves live", async () => {
		const leo = await s.n.person("Leo", team);
		const shut = await s.session("Shut", {}, project);
		const hidden = await s.session("Private", { shared: false }, project);
		// Read and Send withheld from Leo on the shared session's agent thing.
		const agent = await s.agentOf(shut);
		const party = { kind: "person", person: leo.person } as const;
		await s.n.tick(shut, agent, party, "read", false);
		await s.n.tick(shut, agent, party, "send", false);
		await report(shut, { lastMessageAt: 500, answeredAt: 400, run: { kind: "busy" }, busy: 1 });
		await report(hidden, { lastMessageAt: 600, answeredAt: 600, run: { kind: "busy" }, busy: 1 });
		// Leo can't hold the agent thing (nothing given him there), yet sees the session's row.
		await assert.rejects(s.n.granted(leo, shut, agent), (error) => isChordError(error, "forbidden"));
		await as(leo, async (ctx) => {
			const here = await selection(ctx, ProjectSessions, project);
			const level = await children(ctx, project);
			const [row] = await rowsOf(here, (rows) => rows.length === 1, ctx);
			assert.deepEqual([row?.row, row?.attention, row?.summary?.answeredAt], [shut, "working", 400]);
			assert.deepEqual(
				level.children.value.rows.map(({ workspace }) => workspace),
				[shut],
			);
		});
		await as(leo, async (ctx) => {
			const active = await selection(ctx, ActiveSessions, team);
			assert.deepEqual(rowKeys(await rowsOf(active, (rows) => rows.length === 1, ctx)), [shut]);
			// The project's people from above hidden: Leo is no longer present there (its own lists deny him now), and its
			// sessions' rows leave his Selection over the team, live.
			await s.n.things.setDefaults({ workspace: project, showsPeople: false }, context);
			await rowsOf(active, (rows) => rows.length === 0, ctx, "gone from active");
		});
	});

	it("refuses a mark on a session the person isn't present in as one that doesn't exist", async () => {
		const leo = await s.n.person("Leo", team);
		const hidden = await s.session("Private", { shared: false }, project);
		const refusals: unknown[] = [];
		await as(leo, async (ctx) => {
			for (const session of [hidden, ids.session("no-such-session")]) {
				await read(ctx, session, 5).catch((error: unknown) => refusals.push(error));
			}
		});
		assert.equal(refusals.length, 2);
		// The same refusal (its message names the caller's own arguments only).
		const shapes = refusals.map((error) => (isChordError(error) ? [error.code, error.details] : error));
		assert.deepEqual(shapes[0], shapes[1]);
		assert.ok(isChordError(refusals[0], "forbidden"));
	});
});

describe("archived sessions", () => {
	it("leave every live list with their workspace and come back restored with their facts and marks", async () => {
		const leo = await s.n.person("Leo", team);
		const notes = await s.session("Release notes", {}, project);
		await report(notes, { lastMessageAt: 900, answeredAt: 900 });
		await as(leo, async (ctx) => {
			await read(ctx, notes, 800);
			const active = await selection(ctx, ActiveSessions, team);
			const here = await selection(ctx, ProjectSessions, project);
			await rowsOf(active, (rows) => rows.length === 1, ctx, "unread");
			// The session archived: out of both lists, in its project's archived fold.
			await s.n.things.setArchived({ parent: project, workspace: notes, archived: true }, context);
			await rowsOf(active, (rows) => rows.length === 0, ctx, "archived: active");
			await rowsOf(here, (rows) => rows.length === 0, ctx, "archived: here");
			const fold = await ctx.get(ArchivedList, { workspace: project, screen: "screen" }, { readyTimeout: 500 });
			(await fold.list.watch(ctx)).start(async () => {});
			await until(
				fold.list,
				(list) => list?.rows.some(({ workspace }) => workspace === notes),
				within("the fold", ctx),
			);
			await s.n.things.setArchived({ parent: project, workspace: notes, archived: false }, context);
			const [back] = await rowsOf(active, (rows) => rows.length === 1, ctx, "restored");
			assert.deepEqual([back?.touchedAt, back?.summary?.answeredAt, back?.marks[ReadAt.name]], [900, 900, 800]);
			// Its project archived: the session leaves with it, and comes back with it.
			await s.n.things.setArchived({ parent: team, workspace: project, archived: true }, context);
			await rowsOf(active, (rows) => rows.length === 0, ctx, "project archived");
			await s.n.things.setArchived({ parent: team, workspace: project, archived: false }, context);
			const [again] = await rowsOf(active, (rows) => rows.length === 1, ctx, "project restored");
			assert.deepEqual([again?.row, again?.marks[ReadAt.name]], [notes, 800]);
		});
	});
});
