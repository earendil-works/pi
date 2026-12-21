// The cleanup when a source goes (one policy, people.md §7), in the commit of the write that removes it.
// A transaction reads the committed rows, never its own deletes: which persons go is decided once at the write's end
// (`settle`), with everything the write retires (`Retiring`) counted as gone. A removed person's sign-ins end right
// after the commit.

import {
	and,
	type ColumnRefs,
	type Columns,
	eq,
	type GroupId,
	inArray,
	type ManagedByKey,
	type PartyKey,
	type PersonId,
	prefix,
	query,
	type SourceKey,
	type StringSchema,
	type Table,
	type TableDefinition,
	type ThingId,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	type CleanupSource,
	INVITE_KEY_PREFIX,
	managedByKey,
	partyKey,
	SYSTEM_KEY_PREFIX,
	sourceKey,
} from "./contract.ts";
import { GroupMembers, Groups, Persons } from "./people.ts";
import { type Changes, NOT_ARCHIVED, type Retiring, Roles, type Tables } from "./tables.ts";

/** The cleanup's writes inside a store transaction; none checks a caller. */
export class Cleanup {
	readonly #t: Tables;

	constructor(t: Tables) {
		this.#t = t;
	}

	/**
	 * The cleanup when an automated source goes (one policy, one commit): (1) what `source` wrote (role rows, group
	 * members, invite links and the role rows their redemptions wrote); (2) the groups it manages, with all that names
	 * them, whoever wrote it; (3) the persons it made of whom nothing is left, decided at the write's end (`settle`:
	 * their sign-ins end after the commit). A person's or an agent's acts by hand are `manual`, no source's: the types
	 * keep them out of reach.
	 */
	async deleteEverythingFrom(tx: Tx, changes: Changes, source: CleanupSource): Promise<null> {
		const t = this.#t;
		const key = sourceKey(source);
		tx.deleteWhere(t.roles, (r) => eq(r.sourceKey, key));
		// The rows and memberships its links wrote, set by it (index `by_setter`: its links spent, expired or revoked
		// too), as its own; its own memberships are set by it too.
		const links = new Set<SourceKey>();
		for await (const { sourceKey: link } of tx.rows(
			t.roles,
			query(Roles)
				.where((r) => and(eq(r.byKey, key), prefix(r.sourceKey, INVITE_KEY_PREFIX)))
				.orderBy((r) => r.sourceKey, "asc"),
		)) {
			links.add(link);
		}
		for await (const { sourceKey: link } of tx.rows(
			t.groupMembers,
			query(GroupMembers)
				.where((m) => and(eq(m.byKey, key), prefix(m.sourceKey, INVITE_KEY_PREFIX)))
				.orderBy((m) => m.sourceKey, "asc"),
		)) {
			links.add(link);
		}
		if (links.size > 0) tx.deleteWhere(t.roles, (r) => and(eq(r.byKey, key), prefix(r.sourceKey, INVITE_KEY_PREFIX)));
		tx.deleteWhere(t.groupMembers, (m) => eq(m.byKey, key));
		// Gone with the source for its persons' settling: a row its link wrote keeps no one.
		for (const link of links) changes.retiring.sources.add(link);
		// The invite links it made (index `by_maker`).
		tx.deleteWhere(t.invites, (r) => eq(r.byKey, key));
		// A thing manages no group (a source's groups are a provider's or a plugin's).
		if (source.kind !== "thing") await this.#removeManaged(tx, changes, managedByKey(source));
		changes.retiring.sources.add(key);
		return null;
	}

	/**
	 * Step 3 of the cleanup, once at the end of a write: of the persons the sources it retired made, those of whom
	 * nothing is left once it commits go (their sign-ins end after the commit). Decided last, so what the write retires
	 * after a source (a second thing of a cleared workspace, the groups it manages) counts as gone too.
	 */
	async settle(tx: Tx, changes: Changes): Promise<void> {
		const { sources } = changes.retiring;
		if (sources.size === 0) return;
		const made = [];
		for await (const { person, owner } of rowsNaming(tx, this.#t.persons, Persons, (p) => p.madeByKey, [
			...sources,
		])) {
			if (owner === 0) made.push(person);
		}
		if (made.length === 0) return;
		const left = await this.#somethingLeftOf(tx, made, changes.retiring);
		// No one else gave them anything: they go, with what they wrote about themselves.
		const going = made.filter((person) => !left.has(person));
		if (going.length > 0) await this.#forget(tx, changes, going);
	}

	/**
	 * Removes people from the Pi (an owner's act or the end of enrollment). `#forget` takes what names them with them;
	 * their sign-ins end after the commit. The rows they set for others, what they made and whom they brought in stay.
	 */
	async removePeople(tx: Tx, changes: Changes, persons: readonly PersonId[]): Promise<null> {
		await this.#forget(tx, changes, persons);
		return null;
	}

	/**
	 * What goes with removed workspace `workspace` of what it manages: its own groups (with their
	 * memberships and every row naming them); what is written there counts as gone for the write's cleanup.
	 */
	async retireWorkspace(tx: Tx, changes: Changes, workspace: WorkspaceId): Promise<void> {
		await this.#removeManaged(tx, changes, managedByKey({ kind: "workspace", workspace }));
		changes.retiring.workspaces.add(workspace);
	}

	/** Removes every group the source or workspace with key `key` manages (index `by_manager`). */
	async #removeManaged(tx: Tx, changes: Changes, key: ManagedByKey): Promise<void> {
		const managed = [];
		for await (const { group } of tx.rows(
			this.#t.groups,
			query(Groups).where((g) => eq(g.managedByKey, key)),
		)) {
			managed.push(group);
		}
		for (const group of managed) await this.removeGroup(tx, changes, group);
	}

	/** Removes `group`: its members, every workspace entry, grant and invite link naming it, its row. */
	async removeGroup(tx: Tx, changes: Changes, group: GroupId): Promise<null> {
		const t = this.#t;
		changes.retiring.groups.add(group);
		// Its views (`GroupAccess`) look again: the group is gone.
		tx.deleteWhere(t.groupMembers, (r) => eq(r.group, group));
		await this.#unname(tx, partyKey({ kind: "group", group }));
		// The invite links that would join it (index `by_group`): a link never quietly loses its group.
		tx.deleteWhere(t.invites, (r) => eq(r.group, group));
		tx.delete(t.groups, { group });
		return null;
	}

	/**
	 * Of `persons`, those someone else gave something that is left once the write commits: a role row at a live place
	 * or a membership naming them, written by another than themselves (`givenByAnother`), but the rows the write deletes
	 * (`retiring`: the rows of the sources it retired, of the groups it removes, on the things it removes, at the
	 * workspaces it clears). A row by hand (`manual`) always counts: who did it is not recorded, and a person a source
	 * made can give themselves something only with Share, which someone else gave them, so they would stay anyway. The
	 * rows about themselves (sourced as them, or the system's: a maker's Admin of what they made) keep no one. A
	 * transaction's reads see the committed rows, not its own deletes, so those are left out by what they are. Two reads
	 * for all of them (each an index search, IN).
	 */
	async #somethingLeftOf(tx: Tx, persons: readonly PersonId[], retiring: Retiring): Promise<ReadonlySet<PersonId>> {
		const t = this.#t;
		const parties = persons.map((person) => partyKey({ kind: "person", person }));
		// A row a person wrote about themselves (a maker's own rows) has their own source.
		const personOf = new Map(persons.map((person) => [partyKey({ kind: "person", person }), person]));
		const { sources, things: retired, groups: removed, workspaces } = retiring;
		const groups = new Set([...removed].map((group) => partyKey({ kind: "group", group })));
		const gone = (row: {
			sourceKey: SourceKey;
			group?: GroupId;
			partyKey?: PartyKey;
			thing?: ThingId;
			workspace?: WorkspaceId;
		}) =>
			sources.has(row.sourceKey) ||
			(row.group !== undefined && removed.has(row.group)) ||
			(row.partyKey !== undefined && groups.has(row.partyKey)) ||
			(row.thing !== undefined && retired.has(row.thing)) ||
			(row.workspace !== undefined && workspaces.has(row.workspace));
		const left = new Set<PersonId>();
		for await (const row of rowsNaming(tx, t.groupMembers, GroupMembers, (r) => r.person, persons)) {
			if (givenByAnother(row.person, row.sourceKey) && !gone(row)) left.add(row.person);
		}
		// A role at an archived place keeps no one: only the live ones are read (index `archived_party`).
		const live = query(Roles).where((r) => and(inArray(r.partyKey, parties), eq(r.archivedAt, NOT_ARCHIVED)));
		for await (const row of tx.rows(
			t.roles,
			live.orderBy((r) => r.partyKey, "asc"),
		)) {
			const person = personOf.get(row.partyKey)!;
			if (!givenByAnother(person, row.sourceKey)) continue;
			const at = { thing: row.at as ThingId, workspace: row.at as WorkspaceId };
			if (!gone({ ...row, ...at })) left.add(person);
		}
		return left;
	}

	/** Deletes every role row and elevation naming the party with key `partyKey`, whoever wrote it. */
	async #unname(tx: Tx, partyKey: PartyKey): Promise<void> {
		tx.deleteWhere(this.#t.roles, (r) => eq(r.partyKey, partyKey));
		tx.deleteWhere(this.#t.elevations, (e) => eq(e.partyKey, partyKey));
	}

	/**
	 * Drops `persons`' rows and what still names them (their role rows, their own memberships; the invite links they
	 * made), one delete per table; the plugins' steps for them (their sign-ins end) run after the commit
	 * (`changes.removedPersons`: the job starts with it). What they made stays (`madeBy` as history).
	 */
	async #forget(tx: Tx, changes: Changes, persons: readonly PersonId[]): Promise<void> {
		const t = this.#t;
		const parties = persons.map((person) => partyKey({ kind: "person", person }));
		// Roster snapshots must no longer resolve any subject to a person who has been removed.
		tx.deleteWhere(t.enrollments, (r) => inArray(r.person, persons));
		tx.deleteWhere(t.groupMembers, (r) => inArray(r.person, persons));
		tx.deleteWhere(t.roles, (r) => inArray(r.partyKey, parties));
		tx.deleteWhere(t.elevations, (e) => inArray(e.partyKey, parties));
		// Their marks (the key's prefix).
		tx.deleteWhere(t.marks, (r) => inArray(r.person, persons));
		// The invite links they made (index `by_maker`); whom they brought in stays.
		const makers = persons.map((person) => sourceKey({ kind: "person", person }));
		tx.deleteWhere(t.invites, (r) => inArray(r.byKey, makers));
		for (const person of persons) {
			tx.delete(t.persons, { person });
			changes.removedPersons.push(person);
		}
	}
}

/**
 * Whether a row naming `person` with source key `key` was given by someone else, so it keeps them when what made them
 * goes: not their own (sourced as them), not the system's (their maker's Admin of what they made, the owner's). Only a
 * live place's role counts: one at an archived place keeps no one and goes with them (restoring the place brings it
 * back without them). The cleanup's rule and the invite links' (`invite-links.ts`: who a revoke removes, read from the
 * World's live rows) alike.
 */
export function givenByAnother(person: PersonId, key: SourceKey): boolean {
	return key !== sourceKey({ kind: "person", person }) && !key.startsWith(SYSTEM_KEY_PREFIX);
}

/** A text column of a table, as a query's callbacks name it. */
type TextRef = ColumnRefs<{ text: StringSchema }>["text"];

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
