// Who is who (target §10): the tables of persons, groups, members and invites, and the writes on persons and groups.
// The machine owner's person is made at the store's first start and marked (`pi.things.owner`): the person the owner
// link signs in as, who stays an owner. Owners give others the flag and take it, so several persons may have it.

import {
	and,
	type Brand,
	EpochMs,
	eq,
	GroupId,
	int,
	invalid,
	json,
	ManagedByKey,
	PersonId,
	type PiRoamPrincipal,
	PluginName,
	query,
	SourceKey,
	type StoreSelf,
	str,
	type TableOf,
	type ThingId,
	type Tx,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { Reads } from "./caches.ts";
import { THINGS } from "./callers.ts";
import {
	ManagedBy,
	managedByKey,
	type NamedSource,
	type Source,
	Source as SourceSchema,
	sourceKey,
	THINGS_PLUGIN,
	takenByRemoveMember,
} from "./contract.ts";
import { InviteUses } from "./lists.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";
import type { Rung } from "./rungs.ts";

/** A person's id and name, joined to their memberships' rows (a group's members, with names). */
export const PersonColumns = thingsPlugin.columns("person-columns", {
	columns: { person: PersonId, name: str() },
	key: ["person"],
});

/**
 * Every person: name, the owner flag (1: an owner; an index column, so an int), who made them. By owner; by maker (the
 * persons a source made go with it when nothing else is left of them).
 */
export const Persons = thingsPlugin.table("persons", {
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

/** A group's id, name and manager's key, joined to its members' rows. */
export const GroupColumns = thingsPlugin.columns("group-columns", {
	columns: { group: GroupId, name: str(), managedByKey: ManagedByKey },
	key: ["group"],
});

/** Every group: name, who changes its members. By manager (its cleanup, a manager's groups). */
export const Groups = thingsPlugin.table("groups", {
	version: 1,
	columns: {
		group: GroupId,
		name: str(),
		managedBy: json(ManagedBy, { version: 1 }),
		managedByKey: ManagedByKey,
	},
	key: ["group"],
	indexes: { by_manager: ["managedByKey"] },
	exposes: GroupColumns,
});

/**
 * A person in a group, as one source put them there (two sources: two rows), and who set it (`byKey`: the source's own,
 * or for an invite link's the link's maker). By person; by source; by who set it (an automated source's cleanup takes
 * the memberships its links added, spent or gone too).
 */
export const GroupMembers = thingsPlugin.table("group-members", {
	version: 1,
	columns: {
		group: GroupId,
		person: PersonId,
		source: json(SourceSchema, { version: 1 }),
		sourceKey: SourceKey,
		byKey: SourceKey,
	},
	key: ["group", "person", "sourceKey"],
	indexes: { by_person: ["person"], by_source: ["sourceKey"], by_setter: ["byKey", "sourceKey"] },
});

/** A verified scope still enrolls this subject. A person may be enrolled by more than one scope. */
export const PluginPeople = thingsPlugin.table("plugin-people", {
	version: 1,
	columns: { plugin: PluginName, provider: str(), scope: str(), subject: str(), person: PersonId },
	key: ["plugin", "provider", "scope", "subject"],
	indexes: { by_subject: ["plugin", "provider", "subject"], by_person: ["person"] },
});

/** The machine's owner (row `owner`): the person the store made at its first start, whom the owner link signs in as. */
export const OwnerMark = thingsPlugin.table("owner", {
	version: 1,
	columns: { mark: str(), person: PersonId },
	key: ["mark"],
});

/**
 * An invite link (target §10; `invites.ts`): into which workspace and to what there (`target`: one thing, `""` for the
 * workspace itself), giving which rung (`role`), the inviter's note (`""`: none; "for Leo", offered to its newcomer, who
 * picks their own name), until when (ms), how often it may be used (`uses`: a count or `unlimited`) and how often it
 * was (`used`), the group it joins too (`""`: none), who made it (`by`: a person or an agent, kept to check their Share
 * again at redemption, or an automated source, whose cleanup takes it), and for a one-use link redeemed by a new person
 * whose sign-in is not issued yet, that person (`redeemedBy`, `""`: none), and its secret (`secret`, `""` for a link
 * that kept none) so its Share holders can copy the link again (`Workspace.inviteLink`); redemption checks its hash.
 * Never in the World's cache: read by key only. By expiry (the sweep), unused by expiry, by maker (a source's or a removed person's
 * cleanup), by workspace (a removed workspace's; Share's links list), by target (a removed thing's), by group (a
 * removed group's).
 */
export const Invites = thingsPlugin.table("invites", {
	version: 1,
	columns: {
		invite: str<InviteId>(),
		hash: str(),
		workspace: WorkspaceId,
		target: str<ThingId>(),
		role: str<Rung>(),
		note: str(),
		expiresAt: EpochMs,
		uses: json(InviteUses, { version: 1 }),
		used: int(),
		group: GroupId,
		by: json(SourceSchema, { version: 1 }),
		byKey: SourceKey,
		redeemedBy: PersonId,
		secret: str({ default: "" }),
	},
	key: ["invite"],
	indexes: {
		by_expiry: ["expiresAt"],
		// The unused links by expiry: a sweep of the expired links that no one used.
		by_used_expiry: ["used", "expiresAt", "invite"],
		by_maker: ["byKey"],
		by_workspace: ["workspace"],
		by_target: ["target"],
		by_group: ["group"],
	},
});

/** An invite link's target when it is the workspace itself. */
export const NO_TARGET = "" as ThingId;

/** Whether invite link `link` is still open at `now`: not expired, not used up (Share's links list shows it). */
export function linkOpen(
	link: { readonly expiresAt: number; readonly uses: number | "unlimited"; readonly used: number },
	now: number,
): boolean {
	return link.expiresAt > now && (link.uses === "unlimited" || link.used < link.uses);
}

/** An invite link's id (`<invite>.<secret>` is the link): made by `InviteWrites.create`. */
export type InviteId = Brand<string, "pi.things.invite">;

const ENROLLMENT = "enrollment/";
const ENROLLMENT_KEY = sourceKey({ kind: "plugin", plugin: THINGS_PLUGIN, name: ENROLLMENT });

/**
 * The lifecycle source of people imported by a plugin's roster, not people it made for other reasons: the things
 * layer's named source `enrollment/<plugin>`.
 */
export function enrollmentSource(plugin: PluginName): Source {
	return { kind: "plugin", plugin: THINGS_PLUGIN, name: ENROLLMENT + plugin };
}

/** The plugin managing a roster-created person, as recorded on the person's row. */
export function enrollmentPlugin(madeBy: SourceKey): PluginName | undefined {
	return madeBy.startsWith(ENROLLMENT_KEY) ? (madeBy.slice(ENROLLMENT_KEY.length) as PluginName) : undefined;
}

/** A new person's id: the one place a person's id is made. */
function newPerson(): PersonId {
	return uuidv7() as PersonId;
}

/** The people tables, as the store's factory opened them. */
export type PeopleTables = {
	readonly persons: TableOf<typeof Persons>;
	readonly groups: TableOf<typeof Groups>;
	readonly groupMembers: TableOf<typeof GroupMembers>;
	readonly enrollments: TableOf<typeof PluginPeople>;
	readonly owner: TableOf<typeof OwnerMark>;
	readonly invites: TableOf<typeof Invites>;
};

/** The people tables, opened on `self` (the store's factory). */
export function openPeopleTables(self: StoreSelf<PiRoamPrincipal>): PeopleTables {
	return {
		persons: self.table(Persons),
		groups: self.table(Groups),
		groupMembers: self.table(GroupMembers),
		enrollments: self.table(PluginPeople),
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
	 * The machine's owner, the person the `owner` mark names: found, or made now at the store's first start, named after
	 * the machine's user `user` (capitalised; "Owner" for an empty one; people rename it), with the owner flag, and
	 * marked (the owner link signs in as them; their Admin row at Pi is the store's, written in the same transaction).
	 */
	async ensureOwner(tx: Tx, user: string): Promise<{ readonly kind: "found" | "made"; readonly person: PersonId }> {
		const marked = await tx.get(this.#t.owner, { mark: "owner" });
		if (marked !== undefined) return { kind: "found", person: marked.person };
		const person = newPerson();
		const name = user === "" ? "Owner" : `${user[0]!.toUpperCase()}${user.slice(1)}`;
		tx.put(this.#t.persons, { person, name, owner: 1, madeBy: THINGS, madeByKey: sourceKey(THINGS) });
		tx.put(this.#t.owner, { mark: "owner", person });
		return { kind: "made", person };
	}

	/**
	 * Gives person `person` the owner flag or takes it (`AllPeople.setOwner`, target §10); answers whether it changed
	 * (their row at Pi goes with it: the store's).
	 */
	async setOwner(tx: Tx, { person, owner }: { person: PersonId; owner: boolean }): Promise<boolean> {
		const row = await tx.get(this.#t.persons, { person });
		const flag = owner ? 1 : 0;
		// No person: the write's check refuses it in the commit step.
		if (row === undefined || row.owner === flag) return false;
		tx.update(this.#t.persons, { person }, { owner: flag });
		return true;
	}

	/** Renames person `person` (target §10: their own rename, `Person.renamePerson`); refused for none. */
	async renamePerson(tx: Tx, { person, name }: { person: PersonId; name: string }): Promise<null> {
		const row = await tx.get(this.#t.persons, { person });
		if (row === undefined) throw invalid("args", `things: no person ${person}`);
		tx.update(this.#t.persons, { person }, { name });
		return null;
	}

	/** Makes a group managed by `managedBy`; answers its id. */
	async makeGroup(tx: Tx, { name, managedBy }: { name: string; managedBy: ManagedBy }): Promise<GroupId> {
		// A group's id is made here.
		const group = uuidv7() as GroupId;
		tx.put(this.#t.groups, { group, name, managedBy, managedByKey: managedByKey(managedBy) });
		return group;
	}

	/** Renames group `group` (`Group.renameGroup`; decided by the write's check, `groupRefusal`: it exists). */
	renameGroup(tx: Tx, { group, name }: { group: GroupId; name: string }): null {
		tx.update(this.#t.groups, { group }, { name });
		return null;
	}

	/** Puts `person` into `group` as `source` did (a second source: a second row). */
	addToGroup(tx: Tx, { group, person, source }: { group: GroupId; person: PersonId; source: Source }): null {
		// Decided by the write's check (`addToGroupRefusal`): both exist.
		const key = sourceKey(source);
		tx.put(this.#t.groupMembers, { group, person, source, sourceKey: key, byKey: key });
		return null;
	}

	/**
	 * Takes `person` out of `group`: every row of theirs there but a plugin's named source's and a thing's (theirs to
	 * rewrite).
	 */
	async removeMember(tx: Tx, { group, person }: { group: GroupId; person: PersonId }): Promise<null> {
		const rows = query(GroupMembers).where((m) => and(eq(m.group, group), eq(m.person, person)));
		for await (const row of tx.rows(this.#t.groupMembers, rows)) {
			if (takenByRemoveMember(row.source))
				tx.delete(this.#t.groupMembers, { group, person, sourceKey: row.sourceKey });
		}
		return null;
	}

	/**
	 * Replaces the groups the named source `source` (a sign-in provider's) put `person` in with the groups named `names`
	 * (one of the source's groups of a missing name is made, managed by it): the person's rows of the source (index
	 * `by_person`), and the source's groups (index `by_manager`, few).
	 */
	async setSourceGroups(
		tx: Tx,
		{ source, person, groups: names }: { source: NamedSource; person: PersonId; groups: readonly string[] },
	): Promise<null> {
		await this.#mustBePerson(tx, person);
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
				group = await this.makeGroup(tx, { name, managedBy: source });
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
		for (const group of wanted) tx.put(this.#t.groupMembers, { group, person, source, sourceKey: key, byKey: key });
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

	/** Throws (`invalid`) unless person `person` exists. */
	async #mustBePerson(tx: Tx, person: PersonId): Promise<void> {
		if ((await tx.get(this.#t.persons, { person })) === undefined)
			throw invalid("args", `things: no person ${person}`);
	}
}

/**
 * Throws unless group `group` exists in `c`: the check of a rename, a member's removal and the group's removal, after the
 * manager's.
 */
export function groupRefusal(c: Pick<Reads, "groups">, { group }: { readonly group: GroupId }): void {
	if (c.groups.get({ group }) === undefined) throw invalid("args", `things: no group ${group}`);
}

/** Throws unless group `group` and person `person` exist in `c` (`PeopleWrites.addToGroup`'s check). */
export function addToGroupRefusal(
	c: Pick<Reads, "groups" | "persons">,
	{ group, person }: { readonly group: GroupId; readonly person: PersonId },
): void {
	if (c.groups.get({ group }) === undefined) throw invalid("args", `things: no group ${group}`);
	if (c.persons.get({ person }) === undefined) throw invalid("args", `things: no person ${person}`);
}

/**
 * Throws unless person `person` exists in `c`, and for taking the owner flag (`owner: false`), unless they are not the
 * machine's owner `machineOwner` (`machineOwnerStays`): the owner link signs in as them, so they stay an owner, and
 * since no owner is removed from the Pi there is always one (`AllPeople.setOwner`'s check, target §10).
 */
export function setOwnerRefusal(
	c: Pick<Reads, "persons">,
	{ person, owner }: { readonly person: PersonId; readonly owner: boolean },
	machineOwner: PersonId,
): void {
	const row = c.persons.get({ person });
	if (row === undefined) throw invalid("args", `things: no person ${person}`);
	if (owner && row.owner === 0) requireLocallyManaged(row.madeByKey);
	if (!owner && person === machineOwner)
		throw invalid("args", `things: ${person} is the machine's owner`, {
			message: messages.message("machineOwnerStays"),
		});
}

/**
 * Throws unless person `person` exists in `c` and is not an owner (`ownerNotRemoved`): an owner, the caller included,
 * is never removed nor signed out by another (target §10; one's own sign-ins end in the person's own modal route).
 */
export function removableRefusal(c: Pick<Reads, "persons">, { person }: { readonly person: PersonId }): void {
	const row = nonOwnerPerson(c, person);
	requireLocallyManaged(row.madeByKey);
}

/** Bulk revocation is for roster-created people whose identity is managed outside Pi. */
export function revokeDirectAccessRefusal(c: Pick<Reads, "persons">, person: PersonId): void {
	if (enrollmentPlugin(nonOwnerPerson(c, person).madeByKey) === undefined)
		throw invalid("args", "things: a roster does not manage this person", {
			message: messages.message("personLocallyManaged"),
		});
}

function nonOwnerPerson(c: Pick<Reads, "persons">, person: PersonId) {
	const row = c.persons.get({ person });
	if (row === undefined) throw invalid("args", `things: no person ${person}`);
	if (row.owner === 1)
		throw invalid("args", `things: ${person} is an owner`, { message: messages.message("ownerNotRemoved") });
	return row;
}

function requireLocallyManaged(madeBy: SourceKey): void {
	if (enrollmentPlugin(madeBy) !== undefined)
		throw invalid("args", "things: a plugin manages this person", {
			message: messages.message("personPluginManaged"),
		});
}
