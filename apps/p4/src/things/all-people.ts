// Every person in the Pi as the owners' All people lists them (target §10, §14, §20 "This Pi"; `AllPeople`): each
// person with whether they are an owner (and the machine's owner) and a summary of the role rows naming them (at a live
// workspace, or on a live thing at the workspace it lives in, below no removed workspace): the first by place name and
// how many. Whole and live: one of the World's Pi-wide lists, asked again by any change of role rows, presence, names
// (persons made, renamed or gone) or workspaces (`world.ts`). Read from the caches: one pass over the persons and keyed
// reads of each one's rows, no walk of anything else. One person's every row (`PersonRoles`, an owner's sheet of
// them): the same rows, keyed by where each is set; their groups are `Person.groups`. The persons with a role at or
// below a workspace (`RolePersons`, server code): from the same rows, a group's counted for its members.
import type { GroupId, PartyKey, PersonId, ThingOrWorkspaceId, WorkspaceId } from "@earendil-works/p4/v1";
import { asThing, asWorkspace, type Caller, partyKey } from "./contract.ts";
import { comparePersonRoles } from "./fold.ts";
import type { ListReads } from "./list-rows.ts";
import type { PersonRoleRow, PiPersonRow } from "./lists.ts";
import { enrollmentPlugin } from "./people.ts";
import { NO_PARENT } from "./tables.ts";
import { isLive } from "./tree.ts";
import type { Computed } from "./world-rows.ts";

/** Which All people list: for whom (an owner; the object admits no one else). */
export type AllPeopleSource = { readonly asker: Caller };

/** Every person in the Pi with a summary of their roles (see the file's head). */
export function allPeople(r: ListReads, _source: AllPeopleSource): Computed<PiPersonRow> {
	const rows: PiPersonRow[] = [];
	const machineOwner = r.machineOwner();
	for (const { person, name, owner, madeByKey } of r.c.persons.rows()) {
		const plugin = enrollmentPlugin(madeByKey);
		let firstRole: PersonRoleRow | null = null;
		let roleCount = 0;
		let hasDirectGrants = false;
		for (const role of rolesOf(r, person)) {
			roleCount++;
			if (role.role !== "none") hasDirectGrants = true;
			if (firstRole === null || comparePersonRoles(role, firstRole) < 0) firstRole = role;
		}
		rows.push({
			person,
			name,
			owner: owner === 1,
			machineOwner: person === machineOwner,
			firstRole,
			roleCount,
			...(plugin === undefined ? {} : { roster: { plugin, hasDirectGrants } }),
		});
	}
	// Not patched by key: asked again whole (`world.ts`).
	return { rows, rowOf: () => undefined };
}

/**
 * The persons who have a role at a live place at or below workspace `root`, by id (`RolePersons`): a role row giving a
 * rung there (on a workspace or on a thing) naming them or a group they are in, or the owner flag (an owner reaches
 * every place). Every person and group is read once.
 */
export function rolePersons(r: ListReads, root: WorkspaceId): PersonId[] {
	const persons: PersonId[] = [];
	// Whether a group has a row at a live place, by group: a group's members share it.
	const groups = new Map<GroupId, boolean>();
	const groupPlaced = (group: GroupId): boolean => {
		let placed = groups.get(group);
		if (placed === undefined) {
			placed = hasPlacedRow(r, partyKey({ kind: "group", group }), root);
			groups.set(group, placed);
		}
		return placed;
	};
	const inPlacedGroup = (person: PersonId): boolean => {
		for (const { group } of r.c.groupMembers.index("byPerson").get(person).values())
			if (groupPlaced(group)) return true;
		return false;
	};
	for (const { person, owner } of r.c.persons.rows()) {
		if (owner === 1 || hasPlacedRow(r, partyKey({ kind: "person", person }), root) || inPlacedGroup(person))
			persons.push(person);
	}
	return persons.sort();
}

/**
 * Whether party `key` has a role row giving a rung at a live place at or below `root` (index `byParty`); a `none` row
 * gives none.
 */
function hasPlacedRow(r: ListReads, key: PartyKey, root: WorkspaceId): boolean {
	for (const { at, role } of r.c.roles.index("byParty").get(key).values()) {
		if (role === "none") continue;
		const placed = placeOf(r, at);
		if (placed !== undefined && isAtOrBelow(r, placed.workspace, root)) return true;
	}
	return false;
}

/** Whether live workspace `workspace` is `root` or below it: a walk up its parents. */
function isAtOrBelow(r: ListReads, workspace: WorkspaceId, root: WorkspaceId): boolean {
	for (let at = workspace; at !== NO_PARENT; ) {
		if (at === root) return true;
		at = r.c.workspaces.get({ workspace: at })?.parent ?? NO_PARENT;
	}
	return false;
}

/** The role rows naming `person` at live places, each with where it is set (index `byParty`). */
function* rolesOf(r: ListReads, person: PersonId): Generator<PersonRoleRow> {
	for (const { at, role, extras } of r.c.roles
		.index("byParty")
		.get(partyKey({ kind: "person", person }))
		.values()) {
		const placed = placeOf(r, at);
		if (placed !== undefined) yield { at, ...placed, role, extras };
	}
}

/**
 * Where a role row at `at` is set, as the owners read it: a live workspace, or a live thing at the workspace it lives in,
 * with that place's name; `undefined` for a place archived or gone (the row gives nothing there now).
 */
function placeOf(
	r: ListReads,
	at: ThingOrWorkspaceId,
): Pick<PersonRoleRow, "workspace" | "place" | "thing"> | undefined {
	const here = r.c.workspaces.get({ workspace: asWorkspace(at) });
	// A line below a removed workspace stays until the sweep: it is no live place (`isLive`).
	if (here !== undefined)
		return isLive(r.c, here.workspace) ? { workspace: here.workspace, place: here.name, thing: null } : undefined;
	const placed = r.c.places.get({ thing: asThing(at) });
	const thing = r.c.things.get({ thing: asThing(at) });
	const where = placed === undefined ? undefined : r.c.workspaces.get({ workspace: placed.workspace });
	if (thing === undefined || where === undefined || !isLive(r.c, where.workspace)) return undefined;
	return { workspace: where.workspace, place: where.name, thing: { thing: thing.thing, name: thing.name } };
}

/** Which person's roles: whose, for whom (an owner; the object admits no one else). */
export type PersonRolesSource = { readonly asker: Caller; readonly person: PersonId };

/**
 * Every role row naming `source.person` at a live place (`PersonRoles`), keyed by where it is set (the workspace's id,
 * or the thing's); asked again as All people is (`world.ts`).
 */
export function personRoles(r: ListReads, { person }: PersonRolesSource): Computed<PersonRoleRow> {
	return { rows: [...rolesOf(r, person)], rowOf: () => undefined };
}
