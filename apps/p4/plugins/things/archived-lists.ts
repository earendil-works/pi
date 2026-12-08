// The archived fold of a workspace (target §14, "Archived workspaces fold"; `useArchived`): an archived workspace is
// no row of the World's (the caches keep live rows), so the fold reads the store, judged by the same rule as every
// list (`roleAt`). One read at the store's turn, two statements: W's archived child lines (index `archived_children`)
// and the caller's parties' role rows at them (the keys). A child is shown to whom a restore would give a role there:
// the walk from the child (its own rows, as archived, and its Private flag) up through W's live lines. O(archived
// children of W), read while the fold is open: at its opening and whenever a change reaches it (`list-watches.ts`),
// never while it is closed.

import {
	and,
	eq,
	gt,
	inArray,
	type KindName,
	type PartyKey,
	query,
	type ThingOrWorkspaceId,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { partyKeysOf } from "./access-rules.ts";
import type { ListReads } from "./list-rows.ts";
import type { ArchivedRow } from "./lists.ts";
import type { PathAsker } from "./presence-paths.ts";
import { type RoleRowView, roleAt } from "./role-at.ts";
import { NOT_ARCHIVED, Roles, type Tables, Workspaces } from "./tables.ts";

/** Which archived fold: a workspace's, as a person or a session's agents. */
export type ArchivedSource = { readonly workspace: WorkspaceId; readonly caller: PathAsker };

/**
 * The rows of archived fold `source` now, unsorted: W's archived children its caller would have a role in, read in
 * `tx` (`t`'s tables), judged over the World's `reads`.
 */
export async function archivedRows(
	tx: Tx,
	t: Tables,
	reads: ListReads,
	{ workspace, caller }: ArchivedSource,
): Promise<ArchivedRow[]> {
	const walk = reads.rules.walkOf(workspace);
	if (walk === undefined) return [];
	const who = reads.rules.who(caller);
	const lines: ArchivedLine[] = [];
	const below = query(Workspaces).where((w) => and(eq(w.parent, workspace), gt(w.archivedAt, NOT_ARCHIVED)));
	for await (const line of tx.rows(t.workspaces, below)) lines.push(line);
	if (lines.length === 0) return [];
	const parties = [...partyKeysOf(who)];
	const ids: ThingOrWorkspaceId[] = lines.map((line) => line.workspace);
	const archived = new Map<string, RoleRowView>();
	const held = query(Roles).where((r) => and(inArray(r.at, ids), inArray(r.partyKey, parties)));
	// Rows at a few archived children, by place and party (a key built once per row read).
	for await (const row of tx.rows(t.roles, held)) archived.set(`${row.at}\n${row.partyKey}`, row);
	const live = reads.c.roles;
	return lines
		.filter((line) => {
			const steps = [{ at: line.workspace, private: line.private }, ...walk];
			const rowOf = (at: string, key: string) =>
				at === line.workspace
					? archived.get(`${at}\n${key}`)
					: live.get({ at: at as ThingOrWorkspaceId, partyKey: key as PartyKey });
			return roleAt(who.parties!, steps, rowOf).role !== "none";
		})
		.map(archivedRowOf);
}

/** An archived line as the fold shows it. */
function archivedRowOf({ workspace, kind, name, sort }: ArchivedLine): ArchivedRow {
	return { workspace, kind, name, sort };
}

/** The archived lines' fields a list row and the presence rule read. */
type ArchivedLine = {
	readonly workspace: WorkspaceId;
	readonly parent: WorkspaceId;
	readonly kind: KindName;
	readonly name: string;
	readonly sort: string;
	readonly private: boolean;
};
