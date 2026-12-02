// The archived children and roots lists (target §14, "Archived workspaces fold"): an archived workspace is no row of
// the World's (the caches keep live rows), so these lists read the store, judged by the same access rules as every
// list. One read at the store's turn, three statements: for a workspace W's archived children, W's archived child lines
// (index `archived_children`), the person's parties' member rows at them and their switches there (the keys); for a
// person's archived roots, their parties' archived member rows (index `by_party`), those workspaces' lines, and their
// switches there. A child is shown to whom W's live access and the child's own rows count there (`countsAt`); a root
// is an archived workspace right below a live one they would be present in and aren't present at that parent. An
// owner sees every archived child, and has no archived root (theirs is Pi). O(archived children of W) or O(the
// parties' archived member rows), read while the fold is open: at its opening and whenever a change reaches it
// (`list-watches.ts`), never while it is closed.

import { and, eq, gt, inArray, query, type Tx } from "@earendil-works/p4/v1";
import { partyKeysOf, type Who } from "./access-rules.ts";
import { childRowOf, type ListReads } from "./list-rows.ts";
import type { ChildRow } from "./lists.ts";
import { countsAt, type WorkspaceAccess } from "./rules.ts";
import { Switches, slices, type Tables, WorkspaceMembers, Workspaces } from "./tables.ts";

/** Which archived list: a workspace's children (of `kinds`, none: every kind) or a person's roots, as the person. */
export type ArchivedSource =
	| { readonly of: "children"; readonly workspace: string; readonly person: string; readonly kinds: readonly string[] }
	| { readonly of: "roots"; readonly person: string };

/** The rows of archived list `source` now, unsorted: read in `tx` (`t`'s tables), judged over the World's `reads`. */
export async function archivedRows(tx: Tx, t: Tables, reads: ListReads, source: ArchivedSource): Promise<ChildRow[]> {
	const who = reads.rules.who({ kind: "person", person: source.person });
	return source.of === "children" ? children(tx, t, reads, who, source) : roots(tx, t, reads, who);
}

/** W's archived children `who` would be present in, of the source's kinds. */
async function children(
	tx: Tx,
	t: Tables,
	reads: ListReads,
	who: Who,
	{ workspace, kinds }: { readonly workspace: string; readonly kinds: readonly string[] },
): Promise<ChildRow[]> {
	if (reads.c.workspaces.get({ workspace }) === undefined) return [];
	const lines: ArchivedLine[] = [];
	const below = query(Workspaces).where((w) => and(eq(w.parent, workspace), gt(w.archivedAt, 0)));
	for await (const line of tx.rows(t.workspaces, below)) {
		if (kinds.length === 0 || kinds.includes(line.kind)) lines.push(line);
	}
	if (who.everything) return lines.map(childRowOf);
	if (lines.length === 0) return [];
	const parties = [...partyKeysOf(who)];
	const ids = lines.map((line) => line.workspace);
	const members = new RowsAt<true>();
	for (const slice of slices(ids)) {
		const put = query(WorkspaceMembers).where((m) => and(inArray(m.workspace, slice), inArray(m.partyKey, parties)));
		for await (const row of tx.rows(t.workspaceMembers, put)) members.set(row.workspace, row.partyKey, true);
	}
	const switches = await switchesAt(tx, t, ids, parties);
	const above = reads.rules.accessOf(workspace);
	return lines.filter((line) => counts(above, line, parties, members, switches)).map(childRowOf);
}

/** `who`'s archived roots: archived workspaces right below a live one, put in there, not present at that parent. */
async function roots(tx: Tx, t: Tables, reads: ListReads, who: Who): Promise<ChildRow[]> {
	if (who.everything) return [];
	const parties = [...partyKeysOf(who)];
	const members = new RowsAt<true>();
	const theirs = query(WorkspaceMembers).where((m) => and(inArray(m.partyKey, parties), gt(m.archivedAt, 0)));
	for await (const row of tx.rows(t.workspaceMembers, theirs)) members.set(row.workspace, row.partyKey, true);
	const ids = [...members.workspaces()];
	if (ids.length === 0) return [];
	const { rules } = reads;
	const lines: ArchivedLine[] = [];
	for (const slice of slices(ids)) {
		for await (const line of tx.rows(
			t.workspaces,
			query(Workspaces).where((w) => inArray(w.workspace, slice)),
		)) {
			if (line.archivedAt > 0) lines.push(line);
		}
	}
	const switches = await switchesAt(
		tx,
		t,
		lines.map((line) => line.workspace),
		parties,
	);
	// Right below a live workspace: one deeper is reached by restoring the archived one above it (its parent's access
	// is none, so nobody counts there).
	return lines
		.filter((line) => !rules.presentAt(line.parent, who))
		.filter((line) => counts(rules.accessOf(line.parent), line, parties, members, switches))
		.map(childRowOf);
}

/** The archived lines' fields a list row and the presence rule read. */
type ArchivedLine = {
	readonly workspace: string;
	readonly parent: string;
	readonly kind: string;
	readonly name: string;
	readonly sort: string;
	readonly showsPeople: boolean;
};

/** Values by workspace and party (rows read for a few workspaces: nested maps, no joined key). */
class RowsAt<V> {
	readonly #at = new Map<string, Map<string, V>>();

	set(workspace: string, party: string, value: V): void {
		const here = this.#at.get(workspace) ?? new Map<string, V>();
		this.#at.set(workspace, here.set(party, value));
	}

	get(workspace: string, party: string): V | undefined {
		return this.#at.get(workspace)?.get(party);
	}

	workspaces(): Iterable<string> {
		return this.#at.keys();
	}
}

/** The switches of `parties` at `workspaces` (their keys' leading columns: the primary key). */
async function switchesAt(tx: Tx, t: Tables, workspaces: string[], parties: string[]): Promise<RowsAt<boolean>> {
	const switches = new RowsAt<boolean>();
	for (const slice of slices(workspaces)) {
		const shown = query(Switches).where((s) => and(inArray(s.workspace, slice), inArray(s.itemKey, parties)));
		for await (const row of tx.rows(t.switches, shown)) switches.set(row.workspace, row.itemKey, row.shown);
	}
	return switches;
}

/** Whether one of `parties` (the person's own first) counts at archived `line` below `above` (rule 4, `countsAt`). */
function counts(
	above: WorkspaceAccess,
	line: ArchivedLine,
	parties: readonly string[],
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
