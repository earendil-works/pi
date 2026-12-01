// The cleanup when a source goes (one policy, people.md §7), in the commit of the write that removes it: what the
// source wrote, the groups it manages with all that names them, and the persons it made of whom nothing is left
// (their sign-ins end right after the commit); a person's, a group's and a removed workspace's own. A transaction
// reads the committed rows, never its own deletes: which persons go is decided once at the write's end (`settle`),
// with everything the write retires (`Retiring`: sources, things, groups, workspaces) counted as gone.

import {
	type ColumnRefs,
	type Columns,
	type Condition,
	eq,
	inArray,
	query,
	type RowOf,
	type str,
	type Table,
	type TableDefinition,
	type Tx,
} from "@earendil-works/p4/v1";
import type { Touched } from "./access.ts";
import { type CleanupSource, managedByKey, partyKey, sourceKey } from "./contract.ts";
import { GroupMembers, Groups, Persons } from "./people.ts";
import { type Changes, type Retiring, Switches, type Tables, TickRows, WorkspaceMembers } from "./tables.ts";

/** The cleanup's writes inside a store transaction: each says what it touched; none checks a caller. */
export class Cleanup {
	readonly #t: Tables;

	constructor(t: Tables) {
		this.#t = t;
	}

	/**
	 * The cleanup when an automated source goes (one policy, one commit): (1) what `source` wrote (grants, group
	 * members, workspace members, invite links); (2) the groups it manages, with all that names them, whoever wrote it;
	 * (3) the persons it made of whom nothing is left, decided at the write's end (`settle`: their sign-ins end after
	 * the commit). A person's or an agent's acts by hand are `manual`, no source's: the types keep them out of reach.
	 */
	async deleteEverythingFrom(tx: Tx, touched: Changes, source: CleanupSource): Promise<null> {
		const t = this.#t;
		const key = sourceKey(source);
		await deleteTold(tx, t.ticks, TickRows, (r) => eq(r.sourceKey, key), touched.workspaces, "workspace");
		await deleteTold(tx, t.groupMembers, GroupMembers, (r) => eq(r.sourceKey, key), touched.persons, "person");
		await deleteTold(
			tx,
			t.workspaceMembers,
			WorkspaceMembers,
			(r) => eq(r.sourceKey, key),
			touched.workspaces,
			"workspace",
		);
		// The invite links it made (index `by_maker`).
		tx.deleteWhere(t.invites, (r) => eq(r.byKey, key));
		await this.#removeManaged(tx, touched, key);
		touched.retiring.sources.add(key);
		return null;
	}

	/**
	 * Step 3 of the cleanup, once at the end of a write: of the persons the sources it retired made, those of whom
	 * nothing is left once it commits go (their sign-ins end after the commit). Decided last, so what the write retires
	 * after a source (a second thing of a cleared workspace, its Guests group) counts as gone too.
	 */
	async settle(tx: Tx, touched: Changes): Promise<void> {
		const { sources } = touched.retiring;
		if (sources.size === 0) return;
		const made = [];
		for await (const { person, owner } of rowsNaming(tx, this.#t.persons, Persons, (p) => p.madeByKey, [
			...sources,
		])) {
			if (owner === 0) made.push(person);
		}
		if (made.length === 0) return;
		const left = await this.#somethingLeftOf(tx, made, touched.retiring);
		// No one else gave them anything: they go, with what they wrote about themselves.
		const going = made.filter((person) => !left.has(person));
		if (going.length > 0) await this.#forget(tx, touched, going);
	}

	/**
	 * What goes with removed workspace `workspace` of what it manages: its own groups (its Guests group, with their
	 * memberships and every row naming them); what is written there counts as gone for the write's cleanup.
	 */
	async retireWorkspace(tx: Tx, touched: Changes, workspace: string): Promise<void> {
		await this.#removeManaged(tx, touched, managedByKey({ kind: "workspace", workspace }));
		touched.retiring.workspaces.add(workspace);
	}

	/** Removes every group the source or workspace with key `key` manages (index `by_manager`). */
	async #removeManaged(tx: Tx, touched: Changes, key: string): Promise<void> {
		const managed = [];
		for await (const { group } of tx.rows(
			this.#t.groups,
			query(Groups).where((g) => eq(g.managedByKey, key)),
		)) {
			managed.push(group);
		}
		for (const group of managed) await this.removeGroup(tx, touched, group);
	}

	/** Removes `group`: its members, every workspace entry, grant and invite link naming it, its row. */
	async removeGroup(tx: Tx, touched: Changes, group: string): Promise<null> {
		const t = this.#t;
		touched.retiring.groups.add(group);
		// Its views (`GroupAccess`) look again: the group is gone.
		touched.parties.add(partyKey({ kind: "group", group }));
		await deleteTold(tx, t.groupMembers, GroupMembers, (r) => eq(r.group, group), touched.persons, "person");
		await this.#unname(tx, touched, partyKey({ kind: "group", group }));
		// The invite links that would join it (index `by_group`): a link never quietly loses its group.
		tx.deleteWhere(t.invites, (r) => eq(r.group, group));
		tx.delete(t.groups, { group });
		return null;
	}

	/**
	 * Of `persons`, those someone else gave something that is left once the write commits: a put-in, a membership or
	 * a tick row naming them, written by another than themselves, but the rows the write deletes (`retiring`: the rows
	 * of the sources it retired, of the groups it removes, on the things it removes, in the workspaces it clears). A
	 * row by hand (`manual`) always counts: who did it is not recorded, and a person a source made can give themselves
	 * something only with Manage people, which someone else gave them, so they would stay anyway. The rows they wrote
	 * about themselves (a maker's own, sourced as them) keep no one: a guest who wrote a note goes with the share that
	 * made them. A transaction's reads see the committed rows, not its own deletes, so those are left out by what they
	 * are. Three reads for all of them (each an index search, IN).
	 */
	async #somethingLeftOf(tx: Tx, persons: readonly string[], retiring: Retiring): Promise<ReadonlySet<string>> {
		const t = this.#t;
		const parties = persons.map((person) => partyKey({ kind: "person", person }));
		// Party and source keys of a person are the same text (`person/<id>`): one map back to the person, and a row a
		// person wrote about themselves (a maker's own rows) has its source key equal to its party key.
		const personOf = new Map(persons.map((person) => [partyKey({ kind: "person", person }), person]));
		const { sources, things: retired, groups: removed, workspaces } = retiring;
		const groups = new Set([...removed].map((group) => partyKey({ kind: "group", group })));
		const gone = (row: {
			sourceKey: string;
			group?: string;
			partyKey?: string;
			thing?: string;
			workspace?: string;
		}) =>
			sources.has(row.sourceKey) ||
			(row.group !== undefined && removed.has(row.group)) ||
			(row.partyKey !== undefined && groups.has(row.partyKey)) ||
			(row.thing !== undefined && retired.has(row.thing)) ||
			(row.workspace !== undefined && workspaces.has(row.workspace));
		const left = new Set<string>();
		for await (const row of rowsNaming(tx, t.groupMembers, GroupMembers, (r) => r.person, persons)) {
			const own = row.sourceKey === partyKey({ kind: "person", person: row.person });
			if (!own && !gone(row)) left.add(row.person);
		}
		const byParty = [
			rowsNaming(tx, t.workspaceMembers, WorkspaceMembers, (r) => r.partyKey, parties),
			rowsNaming(tx, t.ticks, TickRows, (r) => r.partyKey, parties),
		];
		for (const rows of byParty) {
			for await (const row of rows) {
				if (row.sourceKey !== row.partyKey && !gone(row)) left.add(personOf.get(row.partyKey)!);
			}
		}
		return left;
	}

	/** Deletes every workspace entry, grant and switch naming the party with key `party`, whoever wrote it. */
	async #unname(tx: Tx, touched: Touched, party: string): Promise<void> {
		const t = this.#t;
		const { workspaces } = touched;
		await deleteTold(tx, t.workspaceMembers, WorkspaceMembers, (r) => eq(r.partyKey, party), workspaces, "workspace");
		await deleteTold(tx, t.ticks, TickRows, (r) => eq(r.partyKey, party), workspaces, "workspace");
		await deleteTold(tx, t.switches, Switches, (r) => eq(r.itemKey, party), workspaces, "workspace");
	}

	/**
	 * Drops `persons`' rows and what still names them (rows they wrote about themselves: a maker's own put-in and
	 * ticks, their own memberships; the invite links they made), one delete per table; their sign-ins end after the
	 * commit (`touched.signedOut`: the job starts with it). What they made stays (`madeBy` as history).
	 */
	async #forget(tx: Tx, touched: Changes, persons: readonly string[]): Promise<void> {
		const t = this.#t;
		const parties = persons.map((person) => partyKey({ kind: "person", person }));
		// Each read an index search (IN) in its index's order: the workspaces whose entries change are told.
		for await (const { workspace } of rowsNaming(
			tx,
			t.workspaceMembers,
			WorkspaceMembers,
			(r) => r.partyKey,
			parties,
		))
			touched.workspaces.add(workspace);
		for await (const { workspace } of rowsNaming(tx, t.ticks, TickRows, (r) => r.partyKey, parties))
			touched.workspaces.add(workspace);
		tx.deleteWhere(t.groupMembers, (r) => inArray(r.person, persons));
		tx.deleteWhere(t.workspaceMembers, (r) => inArray(r.partyKey, parties));
		tx.deleteWhere(t.ticks, (r) => inArray(r.partyKey, parties));
		tx.deleteWhere(t.switches, (r) => inArray(r.itemKey, parties));
		// The invite links they made (index `by_maker`); whom they brought in stays.
		const makers = persons.map((person) => sourceKey({ kind: "person", person }));
		tx.deleteWhere(t.invites, (r) => inArray(r.byKey, makers));
		for (const person of persons) {
			tx.delete(t.persons, { person });
			touched.persons.add(person);
			touched.signedOut.push(person);
		}
	}
}

/**
 * Deletes `table`'s rows matching `where`, each one's `column` (its workspace, its person: a text) added to `told`
 * first.
 */
export async function deleteTold<C extends Columns, K extends readonly string[]>(
	tx: Tx,
	table: Table<C, K>,
	definition: TableDefinition<C, K>,
	where: (row: ColumnRefs<C>) => Condition,
	told: Set<string>,
	column: keyof RowOf<C>,
): Promise<void> {
	for await (const row of tx.rows(table, query(definition).where(where))) told.add(String(row[column]));
	tx.deleteWhere(table, where);
}

/** A text column of a table, as a query's callbacks name it. */
type TextRef = ColumnRefs<{ text: ReturnType<typeof str> }>["text"];

/** `table`'s rows whose `column` is one of `values`: an index search (IN), in that column's order (no sort). */
function rowsNaming<C extends Columns, K extends readonly string[]>(
	tx: Tx,
	table: Table<C, K>,
	definition: TableDefinition<C, K>,
	column: (row: ColumnRefs<C>) => TextRef,
	values: readonly string[],
) {
	const naming = query(definition).where((row) => inArray(column(row), values));
	return tx.rows(table, naming.orderBy(column, "asc"));
}
