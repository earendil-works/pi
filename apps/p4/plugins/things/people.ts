// Who is who (data model F, decisions 68, 102, 110): persons with the owner flag, global groups with who manages them
// (target §10: owners, a workspace, a share, a sign-in provider, a plugin), and who is in which group from which
// source, and the invite links that bring people in (their writes are `invites.ts`'s). The tables, and the writes on
// persons and groups the store runs inside its transactions (`PeopleWrites`); what goes with a source when it goes is
// the cleanup's (`cleanup.ts`). The machine owner's person is made at the store's first start and marked
// (`things.owner`): the person the owner link signs in as.

import {
	and,
	type Brand,
	bool,
	defineColumns,
	defineTable,
	EpochMs,
	eq,
	evolveTable,
	GroupId,
	int,
	invalid,
	json,
	ManagedByKey,
	type P4Principal,
	PersonId,
	query,
	SourceKey,
	type StoreSelf,
	str,
	type TableOf,
	type Tx,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Reads } from "./caches.ts";
import { THINGS } from "./callers.ts";
import {
	ManagedBy,
	managedByKey,
	type Source,
	Source as SourceSchema,
	sourceKey,
	takenByRemoveMember,
} from "./contract.ts";

/** A person's id and name, joined to their memberships' rows (a group's members, with names). */
export const PersonColumns = defineColumns("things.person-columns", {
	columns: { person: PersonId, name: str() },
	key: ["person"],
});

/**
 * Every person: name, the owner flag (1: an owner; an index column, so an int), who made them. By owner; by maker (the
 * persons a source made go with it when nothing else is left of them).
 */
export const Persons = defineTable("things.persons", {
	version: 1,
	columns: {
		person: PersonId,
		name: str(),
		owner: int(),
		madeBy: json(SourceSchema, { version: 1 }),
		madeByKey: SourceKey,
	},
	key: ["person"],
	indexes: { by_owner: ["owner"], by_maker: ["madeByKey"] },
	exposes: PersonColumns,
});

/** A group's id, name, manager's key and whether it is outside, joined to its members' rows. */
export const GroupColumns = defineColumns("things.group-columns", {
	columns: { group: GroupId, name: str(), managedByKey: ManagedByKey, outside: bool() },
	key: ["group"],
});

/** Every group: name, who changes its members, whether it is outside. By manager (its cleanup). */
export const Groups = defineTable("things.groups", {
	version: 1,
	columns: {
		group: GroupId,
		name: str(),
		managedBy: json(ManagedBy, { version: 1 }),
		managedByKey: ManagedByKey,
		outside: bool(),
	},
	key: ["group"],
	// By manager (a source's cleanup, a manager's groups); by manager and outside (a workspace's Guests group).
	indexes: { by_manager: ["managedByKey"], outside_of: ["managedByKey", "outside"] },
	exposes: GroupColumns,
});

/** A person in a group, as one source put them there (two sources: two rows). By person; by source. */
export const GroupMembers = defineTable("things.group-members", {
	version: 1,
	columns: { group: GroupId, person: PersonId, source: json(SourceSchema, { version: 1 }), sourceKey: SourceKey },
	key: ["group", "person", "sourceKey"],
	indexes: { by_person: ["person"], by_source: ["sourceKey"] },
});

/** The machine's owner (row `owner`): the person the store made at its first start, whom the owner link signs in as. */
export const OwnerMark = defineTable("things.owner", {
	version: 1,
	columns: { mark: str(), person: PersonId },
	key: ["mark"],
});

/**
 * An invite link as first stored: the name its new person was made with (`name`); the rest as in `Invites`. Kept as
 * the start of the table's history: a store written by it migrates to the newest version when the store opens.
 */
export const InvitesV1 = defineTable("things.invites", {
	version: 1,
	columns: {
		invite: str<InviteId>(),
		hash: str(),
		workspace: WorkspaceId,
		role: str(),
		name: str(),
		expires: EpochMs,
		several: bool(),
		group: GroupId,
		by: json(SourceSchema, { version: 1 }),
		byKey: SourceKey,
		redeemedBy: PersonId,
	},
	key: ["invite"],
	indexes: { by_expiry: ["expires"], by_maker: ["byKey"], by_workspace: ["workspace"], by_group: ["group"] },
});

/**
 * An invite link (target §10; `invites.ts`): into which workspace, as `member` or `guest`, the inviter's note (`""`:
 * none; "for Leo", the name the page offers its newcomer, who picks their own), until when (ms), for several uses or
 * one, the group it joins too (`""`: none), who made it (`by`: a person or an agent, kept to check their Manage people
 * again at redemption, or an automated source, whose cleanup takes it), and for a one-use link redeemed by a new person
 * whose sign-in is not issued yet, that person (`redeemedBy`, `""`: none). Its secret is kept only as its hash. By
 * expiry (the sweep), by maker (a source's or a removed person's cleanup), by workspace (a removed workspace's), by
 * group (a removed group's). Version 2: the name the inviter typed is their note (an old link's name kept as its
 * note), as the newcomer names themself.
 */
export const InvitesV2 = evolveTable(InvitesV1, (t) => t.rename("name", "note"));

/** Version 3: the link's expiry is `expiresAt` (was `expires`), as every time is named. */
export const Invites = evolveTable(InvitesV2, (t) => t.rename("expires", "expiresAt"));

/** An invite link's id (`<invite>.<secret>` is the link): made by `InviteWrites.create`. */
export type InviteId = Brand<string, "invite">;

/** A new person's id: the one place a person's id is made. */
function newPerson(): PersonId {
	return crypto.randomUUID() as PersonId;
}

/** The people tables, as the store's factory opened them. */
export type PeopleTables = {
	readonly persons: TableOf<typeof Persons>;
	readonly groups: TableOf<typeof Groups>;
	readonly groupMembers: TableOf<typeof GroupMembers>;
	readonly owner: TableOf<typeof OwnerMark>;
	readonly invites: TableOf<typeof Invites>;
};

/** The people tables, opened on `self` (the store's factory). */
export function openPeopleTables(self: StoreSelf<P4Principal>): PeopleTables {
	return {
		persons: self.table(Persons),
		groups: self.table(Groups),
		groupMembers: self.table(GroupMembers),
		owner: self.table(OwnerMark),
		invites: self.table(Invites),
	};
}

/** The writes on persons and groups inside a store transaction; none checks a caller. */
export class PeopleWrites {
	readonly #t: PeopleTables;

	constructor(t: PeopleTables) {
		this.#t = t;
	}

	/** Makes a person (no owner flag), made by `madeBy`, with id `person` (a new one if not given); answers it. */
	async createPerson(
		tx: Tx,
		{ name, madeBy, person = newPerson() }: { name: string; madeBy: Source; person?: PersonId },
	): Promise<PersonId> {
		tx.put(this.#t.persons, { person, name, owner: 0, madeBy, madeByKey: sourceKey(madeBy) });
		return person;
	}

	/**
	 * The owner's person, made once, at the store's first start, named after the machine's user `user` (capitalised;
	 * "Owner" for an empty one; people rename it), marked as the machine's owner (the owner link signs in as them).
	 */
	async ensureOwner(tx: Tx, user: string): Promise<null> {
		const owners = await this.#owners(tx, 1);
		if (owners.items.length > 0) return null;
		const person = newPerson();
		const name = user === "" ? "Owner" : `${user[0]!.toUpperCase()}${user.slice(1)}`;
		tx.put(this.#t.persons, { person, name, owner: 1, madeBy: THINGS, madeByKey: sourceKey(THINGS) });
		tx.put(this.#t.owner, { mark: "owner", person });
		return null;
	}

	/** Renames person `person` (target §10: their own rename, `Person.renamePerson`); refused for none. */
	async renamePerson(tx: Tx, { person, name }: { person: PersonId; name: string }): Promise<null> {
		const row = await tx.get(this.#t.persons, { person });
		if (row === undefined) throw invalid("args", `things: no person ${person}`);
		tx.put(this.#t.persons, { ...row, name });
		return null;
	}

	/** Makes a group managed by `managedBy`, outside or not (a share's guest group is outside); answers its id. */
	async makeGroup(
		tx: Tx,
		{ name, managedBy, outside }: { name: string; managedBy: ManagedBy; outside: boolean },
	): Promise<GroupId> {
		// A group's id is made here.
		const group = crypto.randomUUID() as GroupId;
		tx.put(this.#t.groups, { group, name, managedBy, managedByKey: managedByKey(managedBy), outside });
		return group;
	}

	/** Puts `person` into `group` as `source` did (a second source: a second row). */
	addToGroup(tx: Tx, { group, person, source }: { group: GroupId; person: PersonId; source: Source }): null {
		// Decided by the write's check (`addToGroupRefusal`): both exist.
		tx.put(this.#t.groupMembers, { group, person, source, sourceKey: sourceKey(source) });
		return null;
	}

	/** Takes `person` out of `group`: every row of theirs there but a provider's and a share's (theirs to rewrite). */
	async removeMember(tx: Tx, { group, person }: { group: GroupId; person: PersonId }): Promise<null> {
		const rows = query(GroupMembers).where((m) => and(eq(m.group, group), eq(m.person, person)));
		for await (const row of tx.rows(this.#t.groupMembers, rows)) {
			if (takenByRemoveMember(row.source))
				tx.delete(this.#t.groupMembers, { group, person, sourceKey: row.sourceKey });
		}
		return null;
	}

	/**
	 * Replaces the groups sign-in provider `provider` put `person` in with the groups named `names` (one of the
	 * provider's groups of a missing name is made, managed by the provider): the person's rows of the provider's source
	 * (index `by_person`), and the provider's groups (index `by_manager`, few).
	 */
	async setProviderGroups(
		tx: Tx,
		{ provider, person, groups: names }: { provider: string; person: PersonId; groups: readonly string[] },
	): Promise<null> {
		await this.#mustBePerson(tx, person);
		const source: Source = { kind: "provider", name: provider };
		const key = sourceKey(source);
		const manager = managedByKey(source);
		const byName = new Map<string, GroupId>();
		for await (const row of tx.rows(
			this.#t.groups,
			query(Groups).where((g) => eq(g.managedByKey, manager)),
		)) {
			byName.set(row.name, row.group);
		}
		const wanted = new Set<GroupId>();
		for (const name of names) {
			let group = byName.get(name);
			if (group === undefined) {
				group = await this.makeGroup(tx, { name, managedBy: source, outside: false });
				byName.set(name, group);
			}
			wanted.add(group);
		}
		const rows = query(GroupMembers).where((m) => eq(m.person, person));
		for await (const row of tx.rows(this.#t.groupMembers, rows)) {
			if (row.sourceKey === key && !wanted.delete(row.group)) {
				tx.delete(this.#t.groupMembers, { group: row.group, person, sourceKey: key });
			}
		}
		for (const group of wanted) tx.put(this.#t.groupMembers, { group, person, source, sourceKey: key });
		return null;
	}

	/** Takes `source`'s row of `person` in `group` away (another source's row keeps them in). */
	async removeFromGroup(
		tx: Tx,
		{ group, person, source }: { group: GroupId; person: PersonId; source: Source },
	): Promise<null> {
		tx.delete(this.#t.groupMembers, { group, person, sourceKey: sourceKey(source) });
		return null;
	}

	/** The first `count` persons with the owner flag (index `by_owner`). */
	#owners(tx: Tx, count: number) {
		const owners = query(Persons).where((p) => eq(p.owner, 1));
		return tx.page(this.#t.persons, owners, count);
	}

	/** Throws (`invalid`) unless person `person` exists. */
	async #mustBePerson(tx: Tx, person: PersonId): Promise<void> {
		if ((await tx.get(this.#t.persons, { person })) === undefined)
			throw invalid("args", `things: no person ${person}`);
	}
}

/** Throws unless group `group` and person `person` exist in `c` (`PeopleWrites.addToGroup`'s check). */
export function addToGroupRefusal(
	c: Pick<Reads, "groups" | "persons">,
	{ group, person }: { readonly group: GroupId; readonly person: PersonId },
): void {
	if (c.groups.get({ group }) === undefined) throw invalid("args", `things: no group ${group}`);
	if (c.persons.get({ person }) === undefined) throw invalid("args", `things: no person ${person}`);
}
