// The archive list of a workspace W (target §14, "Archive list"; `useArchived`): an archived workspace is no row of
// the World's (the caches keep live rows), so the list reads the store, judged by the same rule as every list
// (`roleAt`). It lists the archived workspaces below W whose parent is live: what a restore brings back (one inside an
// archived workspace comes back with it, or is reached by restoring through it). A row is shown to whom a restore would
// give a role there (the walk from it: its own rows, as archived, and its Private flag, up through its parent's live
// lines) and who is present or inert at its parent now (that parent's name is theirs to see, and Restore is asked
// there): the archived children folds of every live workspace at or below W, as one list.
//
// One read at the store's turn. Finding them never walks the subtree: index `archived_paths` (`archived`, `pathText`)
// reads the archived lines under W in path order, a few at a time; in path order a line's subtree is one range right
// after it, so once that line (or a removed line above it, its subtree still being cleared) is met, the rest of its
// subtree is passed over and the next seek starts past it. The lines read are the rows and at most one seek's worth
// per archived or removed subtree, however much each holds. Then one statement for the reader's parties' role rows at
// the rows found (the keys). Read while the list is open: at its opening and whenever a change reaches it
// (`list-watches.ts`), never while it is closed.

import {
	and,
	eq,
	gte,
	inArray,
	type PartyKey,
	prefix,
	query,
	type ThingOrWorkspaceId,
	type Tx,
	type WorkspaceId,
	type WorkspacePath,
} from "@earendil-works/p4/v1";
import { partyKeysOf } from "./access-rules.ts";
import type { Caches } from "./caches.ts";
import type { ListReads } from "./list-rows.ts";
import type { ArchivedRow } from "./lists.ts";
import type { PathAsker } from "./presence-paths.ts";
import { type RoleRowView, roleAt } from "./role-at.ts";
import { pathOf, Roles, type Tables, Workspaces } from "./tables.ts";

/** Which archive list: a workspace's (`""`: Pi's), as a person or a session's agents. */
export type ArchivedSource = { readonly workspace: WorkspaceId; readonly caller: PathAsker };

/** An archive list as it is read: its workspace resolved, and whether a workspace is on its reader's paths now. */
export type ArchivedRead = ArchivedSource & { readonly onPath: (workspace: WorkspaceId) => boolean };

/**
 * The rows of archive list `source` now, unsorted (see the file's head), read in `tx` (`t`'s tables), judged over the
 * World's `reads`.
 */
export async function archivedRows(
	tx: Tx,
	t: Tables,
	reads: ListReads,
	{ workspace, caller, onPath }: ArchivedRead,
): Promise<ArchivedRow[]> {
	const line = reads.c.workspaces.get({ workspace });
	// No such live workspace, or one below a removed line: nothing below it counts.
	if (line === undefined || reads.rules.walkOf(workspace) === undefined) return [];
	const who = reads.rules.who(caller);
	const found = await archivedTops(tx, t, reads, line.pathText);
	// Where the reader stands at its parent: present, or inert there.
	const lines = found.filter(({ parent }) => onPath(parent) || reads.rules.presentAt(parent, who));
	if (lines.length === 0) return [];
	const parties = [...partyKeysOf(who)];
	const ids: ThingOrWorkspaceId[] = lines.map((line) => line.workspace);
	const archived = new Map<string, RoleRowView>();
	const held = query(Roles).where((r) => and(inArray(r.at, ids), inArray(r.partyKey, parties)));
	// Rows at the archived workspaces found, by place and party (a key built once per row read).
	for await (const row of tx.rows(t.roles, held)) archived.set(`${row.at}\n${row.partyKey}`, row);
	const live = reads.c.roles;
	return lines
		.filter((line) => {
			// The parent is live, and so is every line above it (the seek checked those below W, the start W's walk).
			const steps = [{ at: line.workspace, private: line.private }, ...reads.rules.walkOf(line.parent)!];
			const rowOf = (at: string, key: string) =>
				at === line.workspace
					? archived.get(`${at}\n${key}`)
					: live.get({ at: at as ThingOrWorkspaceId, partyKey: key as PartyKey });
			return roleAt(who.parties!, steps, rowOf).role !== "none";
		})
		.map(({ workspace, kind, name, parent, archivedAt }) => ({ workspace, kind, name, parent, archivedAt }));
}

/**
 * The archived lines below path `under` whose parent is live, in path order: seeks of index `archived_paths`, each
 * reading the next `SEEK_ROWS` archived lines from `from` on. A line in the subtree passed is skipped; any other is
 * judged by the topmost line on its path below `under` that isn't live (itself: a row; or one above it, archived or
 * removed), and `from` moves past that line's subtree. A seek ending short of `SEEK_ROWS` read the last. Each seek
 * counted (`ListReads.archivedSeek`).
 */
async function archivedTops(tx: Tx, t: Tables, reads: ListReads, under: WorkspacePath): Promise<ArchivedLine[]> {
	const tops: ArchivedLine[] = [];
	const below = pathOf(under).length;
	for (let from = under; ; ) {
		reads.archivedSeek();
		const next = query(Workspaces)
			.where((w) => and(eq(w.archived, true), prefix(w.pathText, under), gte(w.pathText, from)))
			.orderBy((w) => w.pathText);
		const { items } = await tx.page(t.workspaces, next, SEEK_ROWS);
		for (const line of items) {
			// Path texts are ids and `/`: code unit order is the index's byte order.
			if (line.pathText < from) continue;
			const path = pathOf(line.pathText);
			// The line itself is archived, so not live: the search always ends.
			const dead = path.findIndex((workspace, at) => at >= below && !live(reads.c, workspace));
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

/** Whether workspace `workspace`'s line is live (the caches keep live lines only). */
function live(c: Caches, workspace: WorkspaceId): boolean {
	return c.workspaces.get({ workspace }) !== undefined;
}

/**
 * The smallest path text after every one in the subtree of the workspace at `path`: its own text (`a/b/`) with its last
 * `/` replaced by the next character, `0` (`a/b0`), the bound Chord's prefix range uses.
 */
function past(path: readonly WorkspaceId[]): WorkspacePath {
	return `${path.join("/")}0` as WorkspacePath;
}

/** The archived lines' fields a list row and the presence rule read. */
type ArchivedLine = Pick<ArchivedRow, "workspace" | "kind" | "name" | "parent" | "archivedAt"> & {
	readonly private: boolean;
};
