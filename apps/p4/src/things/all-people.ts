// Every person in the Pi as the owners' All people lists them (target §10, §14, §20 "This Pi"; `AllPeople`): each
// person with whether they are an owner (and the machine's owner), every role row naming them (at a live workspace, or
// on a live thing at the workspace it lives in, with the place's name and the rung or None it gives) and the groups
// they are in (a group they are in through several sources once). Whole and live: one of the World's Pi-wide lists,
// asked again by any change of role rows, presence (groups and members), names (persons made, renamed or gone) or
// workspaces (`world.ts`). Read from the caches: one pass over the persons and keyed reads of each one's rows and
// memberships, no walk of anything else. A row on a place that is archived or gone is left out: it gives nothing there
// now. One person's roles alone (`PersonRoles`, an owner's sheet of them): the same rows, keyed by where each is set.

import type { GroupId, PersonId, ThingOrWorkspaceId } from "@earendil-works/p4/v1";
import { asThing, asWorkspace, type Caller, partyKey } from "./contract.ts";
import type { ListReads } from "./list-rows.ts";
import type { PersonRoleRow, PiPersonRow } from "./lists.ts";
import { isLive } from "./tree.ts";
import type { Computed } from "./world-rows.ts";

/** Which All people list: for whom (an owner; the object admits no one else). */
export type AllPeopleSource = { readonly asker: Caller };

/** Every person in the Pi with their roles and groups (see the file's head). */
export function allPeople(r: ListReads, _source: AllPeopleSource): Computed<PiPersonRow> {
	const rows: PiPersonRow[] = [];
	const machineOwner = r.machineOwner();
	for (const { person, name, owner } of r.c.persons.rows()) {
		rows.push({
			person,
			name,
			owner: owner === 1,
			machineOwner: person === machineOwner,
			roles: rolesOf(r, person),
			groups: groupsOf(r, person),
		});
	}
	// Not patched by key: asked again whole (`world.ts`).
	return { rows, rowOf: () => undefined };
}

/** The role rows naming `person` at live places, each with where it is set (index `byParty`). */
function rolesOf(r: ListReads, person: PersonId): PiPersonRow["roles"] {
	const roles: PiPersonRow["roles"][number][] = [];
	for (const { at, role, extras } of r.c.roles
		.index("byParty")
		.get(partyKey({ kind: "person", person }))
		.values()) {
		const placed = placeOf(r, at);
		if (placed !== undefined) roles.push({ ...placed, role, extras });
	}
	return roles;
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

/** The groups `person` is in, each once (index `byPerson`). */
function groupsOf(r: ListReads, person: PersonId): PiPersonRow["groups"] {
	const seen = new Set<GroupId>();
	const groups: PiPersonRow["groups"][number][] = [];
	for (const { group } of r.c.groupMembers.index("byPerson").get(person).values()) {
		const line = seen.has(group) ? undefined : r.c.groups.get({ group });
		seen.add(group);
		if (line !== undefined) groups.push({ group, name: line.name, managedBy: line.managedBy });
	}
	return groups;
}

/** Which person's roles: whose, for whom (an owner; the object admits no one else). */
export type PersonRolesSource = { readonly asker: Caller; readonly person: PersonId };

/**
 * Every role row naming `source.person` at a live place (`PersonRoles`), keyed by where it is set (the workspace's id,
 * or the thing's); asked again as All people is (`world.ts`).
 */
export function personRoles(r: ListReads, { person }: PersonRolesSource): Computed<PersonRoleRow> {
	const rows: PersonRoleRow[] = [];
	for (const { at, role, extras } of r.c.roles
		.index("byParty")
		.get(partyKey({ kind: "person", person }))
		.values()) {
		const placed = placeOf(r, at);
		if (placed !== undefined) rows.push({ at, ...placed, role, extras });
	}
	return { rows, rowOf: () => undefined };
}
