// The archive list of a workspace W (target §14, "Archive list"; `useArchived`), and one archived workspace's place
// (`ArchivedPlace`), read from the store.
// An archived workspace is no row of the World's (the caches keep live rows), so the list reads the store, judged by
// the same rule as every list (`roleAt`), and what a restore would give as the restore decides it. A row is shown to
// whom a restore would give a role there and who is present or inert at its parent now (that parent's name is theirs
// to see, and Restore is asked there). A restore makes a
// session Private when a row naming its agents comes back live outside it, so the rows naming the rows' agents are
// read too, and where they sit is what the list depends on besides.
//
// One read at the store's turn that never walks the subtree: index `archived_paths` reads the archived lines under W in
// path order, a few at a time; in path order a line's subtree is one range right after it, so once an archived (or
// removed) line is met, the next seek starts past its subtree. The lines read are the rows and at most one seek's worth
// per archived or removed subtree, however much each holds. Read only while the list is open (`list-watches.ts`).
// One archived workspace's place is the same rule over one line read by key: it is found exactly where an archive list
// at or above its parent would show it, so a caller who knows only its id learns its parent and nothing more.
import {
	and,
	type EpochMs,
	eq,
	gte,
	inArray,
	lt,
	type PartyKey,
	query,
	type Role,
	type ThingOrWorkspaceId,
	type Tx,
	type WorkspaceId,
	type WorkspacePath,
} from "@earendil-works/pi-roam/v1";
import { partyKeysOf } from "./access-rules.ts";
import { agentKeysOf, closesSession, placeOf, sessionOfAgent } from "./archive.ts";
import type { Caches } from "./caches.ts";
import type { ListReads } from "./list-rows.ts";
import type { ArchivedRow } from "./lists.ts";
import type { PathAsker } from "./presence-paths.ts";
import { type RoleRowView, roleAt, type WalkRows } from "./role-at.ts";
import { Elevations, NOT_ARCHIVED, pathOf, Roles, type Tables, Workspaces } from "./tables.ts";

/**
 * What is read, as a person or a session's agents: the archive list of a workspace (`below`; `""`: Pi's), or one
 * archived workspace by its id (`one`: its row where an archive list would show it, else none).
 */
export type ArchivedSource = {
	readonly kind: "below" | "one";
	readonly workspace: WorkspaceId;
	readonly caller: PathAsker;
};

/** An archive list as it is read: its workspace resolved, and whether a workspace is on its reader's paths now. */
export type ArchivedRead = ArchivedSource & { readonly onPath: (workspace: WorkspaceId) => boolean };

/**
 * What an archive list's read found: its rows, unsorted, and the workspaces and things where rows naming their agents
 * sit (what is archived there decides what a restore would give: a change there asks the list again).
 */
export type ArchivedFound = { readonly rows: ArchivedRow[]; readonly depends: ReadonlySet<ThingOrWorkspaceId> };

/** The rows `source` reads now (see the file's head), read in `tx` (`t`'s tables), judged over `reads`. */
export async function archivedRows(tx: Tx, t: Tables, reads: ListReads, source: ArchivedRead): Promise<ArchivedFound> {
	const found =
		source.kind === "below"
			? await archivedBelow(tx, t, reads, source.workspace)
			: await archivedLine(tx, t, reads, source.workspace);
	return judged(tx, t, reads, source, found);
}

/** The archived lines below live workspace `workspace` whose parent is live (`archivedTops`); none for another. */
async function archivedBelow(tx: Tx, t: Tables, reads: ListReads, workspace: WorkspaceId): Promise<ArchivedLine[]> {
	const line = reads.c.workspaces.get({ workspace });
	// No such live workspace, or one below a removed line: nothing below it counts.
	if (line === undefined || reads.rules.walkOf(workspace) === undefined) return [];
	return archivedTops(tx, t, reads, line.pathText);
}

/** Workspace `workspace`'s line, read by key, when it is archived and its parent is live; else none. */
async function archivedLine(tx: Tx, t: Tables, reads: ListReads, workspace: WorkspaceId): Promise<ArchivedLine[]> {
	const line = await tx.get(t.workspaces, { workspace });
	if (line === undefined || line.archivedAt === NOT_ARCHIVED) return [];
	// Its parent live and on no removed line's subtree, as an archive list's seek finds its rows.
	const live = reads.c.workspaces.get({ workspace: line.parent }) !== undefined;
	return live && reads.rules.walkOf(line.parent) !== undefined ? [line] : [];
}

/**
 * Of `found` (archived lines whose parent is live), the rows shown to `source`'s reader: present or inert at the
 * parent, and given a role there by a restore.
 */
async function judged(
	tx: Tx,
	t: Tables,
	reads: ListReads,
	{ caller, onPath }: ArchivedRead,
	found: readonly ArchivedLine[],
): Promise<ArchivedFound> {
	const who = reads.rules.who(caller);
	// Where the reader stands at its parent: present, or inert there.
	const lines = found.filter(({ parent }) => onPath(parent) || reads.rules.presentAt(parent, who));
	if (lines.length === 0) return NOTHING;
	const parties = [...partyKeysOf(who)];
	const ids: ThingOrWorkspaceId[] = lines.map((line) => line.workspace);
	const archived = new Map<string, RoleRowView>();
	// One page holds them all: a row is keyed by its place and party, so there are at most as many as the pairs.
	const held = query(Roles).where((r) => and(inArray(r.at, ids), inArray(r.partyKey, parties)));
	const { items } = await tx.page(t.roles, held, ids.length * parties.length);
	// Rows at the archived workspaces found, by place and party (a key built once per row read).
	for (const row of items) archived.set(`${row.at}\n${row.partyKey}`, row);
	// The reader's elevations at them, archived with them (the key's prefix), by the same key.
	const elevated = new Set<string>();
	const elevations = query(Elevations).where((e) =>
		and(
			inArray(
				e.at,
				lines.map(({ workspace }) => workspace),
			),
			inArray(e.partyKey, parties),
		),
	);
	for (const row of (await tx.page(t.elevations, elevations, ids.length * parties.length)).items)
		elevated.add(`${row.at}\n${row.partyKey}`);
	const { closed, depends } = await closedByRestore(tx, t, reads.c, lines);
	const live = reads.c.roles;
	const rows = lines
		.filter((line) => {
			const steps = [
				{ at: line.workspace, private: line.private || closed.has(line.workspace) },
				// The parent is live, and so is every line above it (checked where the line was found).
				...reads.rules.walkOf(line.parent)!,
			];
			const rows: WalkRows = {
				row: (at, key) =>
					at === line.workspace
						? archived.get(`${at}\n${key}`)
						: live.get({ at: at as ThingOrWorkspaceId, partyKey: key as PartyKey }),
				elevated: (at, key) =>
					at === line.workspace ? elevated.has(`${at}\n${key}`) : reads.rules.elevatedStep(at, key),
			};
			return roleAt(who.parties!, steps, rows).role !== "none";
		})
		.map(({ workspace, kind, name, parent, archivedAt }) => ({ workspace, kind, name, parent, archivedAt }));
	return { rows, depends };
}

const NOTHING: ArchivedFound = { rows: [], depends: new Set() };

/**
 * The archived lines below path `under` whose parent is live, in path order: seeks of index `archived_paths`, each
 * reading the next `SEEK_ROWS` archived lines from `from` to the end of `under`'s subtree. A line in the subtree passed
 * is skipped; any other is judged by the topmost line on its path below `under` that isn't live (itself: a row; or one
 * above it, archived or removed), and `from` moves past that line's subtree. A seek ending short of `SEEK_ROWS` read
 * the last. Each seek counted (`ListReads.archivedSeek`).
 */
async function archivedTops(tx: Tx, t: Tables, reads: ListReads, under: WorkspacePath): Promise<ArchivedLine[]> {
	const tops: ArchivedLine[] = [];
	const below = pathOf(under).length;
	const end = past(pathOf(under));
	for (let from = under; ; ) {
		reads.archivedSeek();
		// One range on the index: from where the last seek ended to the end of the subtree.
		const next = query(Workspaces)
			.where((w) => and(eq(w.archived, true), gte(w.pathText, from), lt(w.pathText, end)))
			.orderBy((w) => w.pathText);
		const { items } = await tx.page(t.workspaces, next, SEEK_ROWS);
		for (const line of items) {
			// Path texts are ids and `/`: code unit order is the index's byte order.
			if (line.pathText < from) continue;
			const path = pathOf(line.pathText);
			// The line itself is archived, so not live (the caches keep live lines only): the search always ends.
			const dead = path.findIndex(
				(workspace, at) => at >= below && reads.c.workspaces.get({ workspace }) === undefined,
			);
			if (dead === path.length - 1) tops.push(line);
			from = past(path.slice(0, dead + 1));
		}
		if (items.length < SEEK_ROWS) return tops;
	}
}

/**
 * The archived lines one seek reads: siblings cost one seek per this many, and a seek that lands in an archived
 * workspace's subtree reads at most this many of its lines before the next starts past it.
 */
const SEEK_ROWS = 64;

/**
 * The smallest path text after every one in the subtree of the workspace at `path`: its own text (`a/b/`) with its last
 * `/` replaced by the next character, `0` (`a/b0`), the bound Chord's prefix range uses.
 */
function past(path: readonly WorkspaceId[]): WorkspacePath {
	return `${path.join("/")}0` as WorkspacePath;
}

/**
 * Which of `lines` (archived workspaces whose parent is live) their restore makes Private, by the restore's own rule
 * (`closesSession`): a row naming a line's agents that its archive holds out (its stamp the line's) and that comes back
 * live with it (its place live now, or coming back: archived by the same archive), at a place other than the line. And
 * the workspaces and things where every row naming their agents sits, held out by this archive or another (a restore of
 * another gives such a row the line's stamp; an archive or a removal there keeps it out). An elevation naming them
 * counts as such a row. Read by index `archived_party` a page at a time (Chord's `rows`), with a keyed read of each
 * row's place.
 */
async function closedByRestore(
	tx: Tx,
	t: Tables,
	c: Caches,
	lines: readonly ArchivedLine[],
): Promise<{ readonly closed: ReadonlySet<WorkspaceId>; readonly depends: ReadonlySet<ThingOrWorkspaceId> }> {
	const byId = new Map(lines.map((line) => [line.workspace as WorkspaceId, line]));
	const closed = new Set<WorkspaceId>();
	const depends = new Set<ThingOrWorkspaceId>();
	const agents = agentKeysOf([...byId.keys()]);
	const judge = async (row: {
		readonly at: ThingOrWorkspaceId;
		readonly partyKey: PartyKey;
		readonly role: Role;
		readonly archivedAt: EpochMs;
	}) => {
		const line = byId.get(sessionOfAgent(row.partyKey))!;
		const place = await placeOf(tx, t, row.at);
		depends.add(row.at);
		depends.add(place);
		if (row.archivedAt !== line.archivedAt || !closesSession(row.role, place, line.workspace)) return;
		const back =
			c.workspaces.get({ workspace: place }) !== undefined ||
			(await tx.get(t.workspaces, { workspace: place }))?.archivedAt === line.archivedAt;
		if (back) closed.add(line.workspace);
	};
	for await (const row of tx.rows(
		t.roles,
		query(Roles).where((r) => inArray(r.partyKey, agents)),
	))
		await judge(row);
	// An elevation of theirs comes back as such a row does (an Admin row's): index `archived_party`.
	for await (const row of tx.rows(
		t.elevations,
		query(Elevations).where((e) => inArray(e.partyKey, agents)),
	))
		await judge({ ...row, role: "admin" });
	return { closed, depends };
}

/** The archived lines' fields a list row and the presence rule read. */
type ArchivedLine = Pick<ArchivedRow, "workspace" | "kind" | "name" | "parent" | "archivedAt"> & {
	readonly private: boolean;
};
