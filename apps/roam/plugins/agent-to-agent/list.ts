// The broker's `list` (`MessagesKind.list`): the sessions the calling session's agents may start with, then those they
// may reply to, a page at a time, never their own session, an archived one or one they can't reach. Three passes, one
// cursor: `network`, the sessions below the network's place (the place of the caller's thing in effect) in id order,
// held as the server through the plugin's Selection, those the rules let the caller start with; `admin`, the sessions
// where the caller's agents are Admin (their `RolePlaces`, held in the caller's own call as they see it) with a thing
// of another network in effect; `replies`, the live sessions they hold a reply grant for but may not start with (those
// are listed already), and none while their `send` is switched off. A page reads at most `PAGE` candidates across the
// passes, going on into the next pass while it has room, so a page may hold fewer sessions than that while `next` says
// more follow.

import {
	type Ctx,
	invalid,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	RolePlaces,
	SelectionList,
	type SelectionRow,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ListedSession, ListPage } from "./contract.ts";
import { type InEffect, targetOf } from "./facts.ts";
import { A2AStore } from "./own.server.ts";
import { agentToAgentPlugin } from "./plugin.ts";
import { startRefusal } from "./rules.ts";

/** Every session at or below a network's place, in id order (no sort keys: the key's order, stable for paging). */
export const NetworkSessions = agentToAgentPlugin.selection("network-sessions", {
	kinds: [SessionWorkspace],
	depth: "everything",
	sort: [],
});

/** The screens of `list`'s Selection, one per calling session. */
const LIST_SCREEN = agentToAgentPlugin.id("list");

/** The most candidates one page reads. */
export const PAGE = 50;

/** A pass of `list` (see the file's head), in order. */
const PASSES = ["network", "admin", "replies"] as const;

/** A pass of `list` (see `PASSES`). */
type Pass = (typeof PASSES)[number];

/** Where a page starts: its pass, and the last session the page before it read in that pass. */
type Cursor = { readonly pass: Pass; readonly after?: SessionId };

/** What one pass read: the sessions it lists, how many candidates it read, and where it stopped (`undefined`: done). */
type Read = { readonly sessions: readonly ListedSession[]; readonly read: number; readonly after?: SessionId };

/** Who lists, and the contexts it reads in: `root` the server's, `ctx` the caller's own call. */
type Lister = {
	readonly from: SessionId;
	readonly mine: InEffect;
	/** Whether the caller may reply (its `send` on): else the replies pass lists none. */
	readonly replies: boolean;
	readonly ctx: Ctx<PiRoamPrincipal>;
	readonly root: Ctx<PiRoamPrincipal>;
};

/** Lists a page for `lister` from `cursor` (see the file's head). */
export async function listPage(lister: Lister, cursor: string | undefined): Promise<ListPage> {
	let at = cursor === undefined ? FIRST : cursorOf(cursor);
	const sessions: ListedSession[] = [];
	let budget = PAGE;
	for (;;) {
		const done = await passRead(lister, at, budget);
		sessions.push(...done.sessions);
		budget -= done.read;
		if (done.after !== undefined) return { sessions, next: cursorText({ pass: at.pass, after: done.after }) };
		const next = PASSES[PASSES.indexOf(at.pass) + 1];
		if (next === undefined) return { sessions };
		at = { pass: next };
		if (budget === 0) return { sessions, next: cursorText(at) };
	}
}

const FIRST: Cursor = { pass: "network" };

/** Reads pass `at.pass` from `at.after` on, at most `budget` candidates. */
function passRead(lister: Lister, at: Cursor, budget: number): Promise<Read> {
	switch (at.pass) {
		case "network":
			return networkRead(lister, at.after, budget);
		case "admin":
			return adminRead(lister, at.after, budget);
		case "replies":
			return repliesRead(lister, at.after, budget);
	}
}

/** The first pass: the network's sessions after `after` the caller may start with. */
async function networkRead({ from, mine, root }: Lister, after: SessionId | undefined, budget: number): Promise<Read> {
	const list = await root.get(SelectionList, {
		// One screen per calling session: its own paging window.
		screen: `${LIST_SCREEN}:${from}`,
		selection: NetworkSessions.name,
		workspace: mine.place,
	});
	try {
		const candidates = await rowsAfter(list, after, budget, root);
		const sessions: ListedSession[] = [];
		for (const { row, name } of candidates.rows) {
			// A Selection of a workspace kind lists lines: each row's key is its workspace's id.
			const session = sessionOf(row as WorkspaceId);
			if (session === from) continue;
			const target = await targetOf(from, session, root);
			if (target.kind !== "live" || target.network !== mine.thing || startRefusal(mine.thing, target) !== undefined)
				continue;
			sessions.push({ may: "start", by: target.inbox === "open" ? "network" : "admin", session, name });
		}
		const last = candidates.rows.at(-1);
		return {
			sessions,
			read: candidates.rows.length,
			...(candidates.more && last !== undefined ? { after: sessionOf(last.row as WorkspaceId) } : {}),
		};
	} finally {
		list.release();
	}
}

/**
 * Up to `budget` of `list`'s rows after `after` (in key order), its window grown with `more` until it has them or the
 * Selection has no more; `more`: rows after those follow. A Selection's window starts at its first row and has no seek
 * (its list takes `first` alone), so the page after k pages reads k + 1 pages of rows (lines of the World's, no
 * session's own read): walking a network of n sessions reads about n² / (2 × PAGE) rows. The candidates' own reads
 * (`targetOf`) stay at a page's.
 */
async function rowsAfter(
	list: Reference<typeof SelectionList>,
	after: SessionId | undefined,
	budget: number,
	root: Ctx<PiRoamPrincipal>,
): Promise<{ readonly rows: readonly SelectionRow[]; readonly more: boolean }> {
	// A list has a window only while followed: the watch keeps it while the page reads.
	const followed = await list.list.watch(root);
	followed.start(async () => {});
	try {
		for (;;) {
			const { rows, moreAfter } = followed.value;
			const fresh = after === undefined ? rows : rows.filter((row) => row.row > after);
			if (fresh.length >= budget || !moreAfter)
				return { rows: fresh.slice(0, budget), more: fresh.length > budget || moreAfter };
			await list.more(root);
		}
	} finally {
		await followed.stop();
	}
}

/**
 * The second pass: the sessions after `after` where the caller's agents are Admin (their `RolePlaces` as they see it,
 * held in their own call) with a thing of another network in effect: the network's own were the first pass's. The
 * list is whole and ordered by key: the page starts at `after` by a binary search and reads its rows from there.
 */
async function adminRead(
	{ from, mine, ctx, root }: Lister,
	after: SessionId | undefined,
	budget: number,
): Promise<Read> {
	const places = await ctx.get(RolePlaces, {
		under: PI_WORKSPACE,
		kind: SessionWorkspace.name,
		containers: false,
		makes: "",
		activity: false,
	});
	const page: { readonly workspace: WorkspaceId; readonly name: string }[] = [];
	let more = false;
	try {
		const listed = await places.list.watch(ctx);
		const rows = listed.value.rows;
		for (let at = after === undefined ? 0 : firstAfter(rows, after); at < rows.length; at++) {
			const row = rows[at]!;
			if (row.role !== "admin" || row.workspace === from) continue;
			if (page.length === budget) {
				more = true;
				break;
			}
			page.push(row);
		}
		await listed.stop();
	} finally {
		places.release();
	}
	const sessions: ListedSession[] = [];
	for (const { workspace, name } of page) {
		const session = sessionOf(workspace);
		const target = await targetOf(from, session, root);
		if (target.kind !== "live" || !target.admin || target.network === undefined || target.network === mine.thing)
			continue;
		sessions.push({ may: "start", by: "admin", session, name });
	}
	const last = page.at(-1);
	return { sessions, read: page.length, ...(more && last !== undefined ? { after: sessionOf(last.workspace) } : {}) };
}

/** The place in `rows` (ordered by their workspace's id) of the first after `after`. */
function firstAfter(rows: readonly { readonly workspace: WorkspaceId }[], after: SessionId): number {
	let low = 0;
	let high = rows.length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (rows[middle]!.workspace <= after) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** The third pass: the live sessions after `after` the caller holds a reply grant for but may not start with. */
async function repliesRead(
	{ from, mine, replies, root }: Lister,
	after: SessionId | undefined,
	budget: number,
): Promise<Read> {
	if (!replies) return NONE;
	const store = await root.get(A2AStore, {});
	// One more than the budget: whether more follow.
	const owed = await store.owedTo({ to: from, ...(after === undefined ? {} : { after }), limit: budget + 1 }, root);
	const page = owed.slice(0, budget);
	const sessions: ListedSession[] = [];
	for (const session of page) {
		const target = await targetOf(from, session, root);
		// Gone; or one the caller may start with, listed already by the passes before.
		if (target.kind !== "live" || startRefusal(mine.thing, target) === undefined) continue;
		sessions.push({ may: "reply", session, name: target.name });
	}
	const last = page.at(-1);
	return { sessions, read: page.length, ...(owed.length > budget && last !== undefined ? { after: last } : {}) };
}

const NONE: Read = { sessions: [], read: 0 };

/** `cursor` as the tools pass it back: a JSON text of a pass and a session. */
function cursorText(cursor: Cursor): string {
	return JSON.stringify(cursor);
}

/** A cursor `list` answered, read back; refused for any other text (the tools' input: a trust boundary). */
function cursorOf(text: string): Cursor {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw badCursor();
	}
	if (typeof value !== "object" || value === null) throw badCursor();
	const { pass, after } = value as { pass?: unknown; after?: unknown };
	if (pass !== "network" && pass !== "admin" && pass !== "replies") throw badCursor();
	if (after !== undefined && typeof after !== "string") throw badCursor();
	// A session's id as `list` answered it: one that is no session's is listed after like any id.
	return after === undefined ? { pass } : { pass, after: after as SessionId };
}

/** The refusal of a cursor `list` never answered. */
function badCursor() {
	return invalid("args", "agent-to-agent: `cursor` is no cursor list answered: pass its `next` as it came");
}
