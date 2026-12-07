// The archived fold of a workspace (target §14, "Archived workspaces fold"; `useArchived`): an archived workspace is
// no row of the World's (the caches keep live rows), so the fold reads the store, judged by the same access rules as
// every list. One read at the store's turn, three statements: W's archived child lines (index `archived_children`),
// the person's parties' member rows at them and their switches there (the keys). A child is shown to whom W's live
// access and the child's own rows count there (`countsAt`): whom a restore would make present there, at every level
// they hold, present or inert. An owner sees every archived child. O(archived children of W), read while the fold is
// open: at its opening and whenever a change reaches it (`list-watches.ts`), never while it is closed.

import {
	and,
	eq,
	gt,
	inArray,
	type KindName,
	type PartyKey,
	type PersonId,
	query,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { partyKeysOf } from "./access-rules.ts";
import { itemPartyKey, partyItemKey } from "./contract.ts";
import type { ListReads } from "./list-rows.ts";
import type { ArchivedRow } from "./lists.ts";
import { countsAt, type WorkspaceAccess } from "./rules.ts";
import { NOT_ARCHIVED, Switches, type Tables, WorkspaceMembers, Workspaces } from "./tables.ts";

/** Which archived fold: a workspace's, as a person. */
export type ArchivedSource = { readonly workspace: WorkspaceId; readonly person: PersonId };

/**
 * The rows of archived fold `source` now, unsorted: W's archived children its person would be present in, read in
 * `tx` (`t`'s tables), judged over the World's `reads`.
 */
export async function archivedRows(
	tx: Tx,
	t: Tables,
	reads: ListReads,
	{ workspace, person }: ArchivedSource,
): Promise<ArchivedRow[]> {
	if (reads.c.workspaces.get({ workspace }) === undefined) return [];
	const who = reads.rules.who({ kind: "person", person });
	const lines: ArchivedLine[] = [];
	const below = query(Workspaces).where((w) => and(eq(w.parent, workspace), gt(w.archivedAt, NOT_ARCHIVED)));
	for await (const line of tx.rows(t.workspaces, below)) lines.push(line);
	if (who.everything) return lines.map(archivedRowOf);
	if (lines.length === 0) return [];
	const parties = [...partyKeysOf(who)];
	const ids = lines.map((line) => line.workspace);
	const members = new RowsAt<true>();
	const put = query(WorkspaceMembers).where((m) => and(inArray(m.workspace, ids), inArray(m.partyKey, parties)));
	for await (const row of tx.rows(t.workspaceMembers, put)) members.set(row.workspace, row.partyKey, true);
	const switches = await switchesAt(tx, t, ids, parties);
	const above = reads.rules.accessOf(workspace);
	return lines.filter((line) => counts(above, line, parties, members, switches)).map(archivedRowOf);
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
	readonly showsPeople: boolean;
};

/** Values by workspace and party (rows read for a few workspaces: nested maps, no joined key). */
class RowsAt<V> {
	readonly #at = new Map<WorkspaceId, Map<PartyKey, V>>();

	set(workspace: WorkspaceId, partyKey: PartyKey, value: V): void {
		const here = this.#at.get(workspace) ?? new Map<PartyKey, V>();
		this.#at.set(workspace, here.set(partyKey, value));
	}

	get(workspace: WorkspaceId, partyKey: PartyKey): V | undefined {
		return this.#at.get(workspace)?.get(partyKey);
	}
}

/** The switches of `parties` at `workspaces` (their keys' leading columns: the primary key). */
async function switchesAt(tx: Tx, t: Tables, workspaces: WorkspaceId[], parties: PartyKey[]): Promise<RowsAt<boolean>> {
	const switches = new RowsAt<boolean>();
	const items = parties.map(partyItemKey);
	const shown = query(Switches).where((s) => and(inArray(s.workspace, workspaces), inArray(s.itemKey, items)));
	for await (const row of tx.rows(t.switches, shown))
		switches.set(row.workspace, itemPartyKey(row.itemKey), row.shown);
	return switches;
}

/** Whether one of `parties` (the person's own first) counts at archived `line` below `above` (rule 4, `countsAt`). */
function counts(
	above: WorkspaceAccess,
	line: ArchivedLine,
	parties: readonly PartyKey[],
	members: RowsAt<true>,
	switches: RowsAt<boolean>,
): boolean {
	return countsAt(
		above,
		line.showsPeople,
		parties,
		true,
		(party) => members.get(line.workspace, party) === true,
		(party) => switches.get(line.workspace, party),
	);
}
