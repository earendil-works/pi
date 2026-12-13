// Every person in the Pi as the owners' All people lists them (target §10, §14, §20 "This Pi"; `AllPeople`): each
// person with whether they are an owner (and the machine's owner), every role row naming them (at a live workspace, or on a live thing at the
// workspace it lives in, with the place's name and the rung or None it gives) and the groups they are in (a group
// they are in through several sources once). Whole and live: one of the World's Pi-wide lists, asked again by any
// change of role rows, presence (groups and members), names (persons made, renamed or gone) or workspaces
// (`world.ts`). Read from the caches: one pass over the persons and keyed reads of each one's rows and memberships, no
// walk of anything else. A row on a place that is archived or gone is left out: it gives nothing there now.

import type { GroupId, PersonId } from "@earendil-works/p4/v1";
import { asThing, asWorkspace, type Caller, partyKey } from "./contract.ts";
import type { ListReads } from "./list-rows.ts";
import type { PiPersonRow } from "./lists.ts";
import type { Computed } from "./world-rows.ts";

/** Which All people list: for whom (an owner; the object admits no one else). */
export type AllPeopleSource = { readonly asker: Caller };

/** Every person in the Pi with their roles and groups (see the file's head). */
export function allPeople(r: ListReads, _source: AllPeopleSource): Computed<PiPersonRow> {
	const rows: PiPersonRow[] = [];
	const machineOwner = r.machineOwner();
	for (const { person, name, owner } of r.c.persons.rows()) {
		const roles = rolesOf(r, person);
		rows.push({
			person,
			name,
			owner: owner === 1,
			machineOwner: person === machineOwner,
			roles,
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
		const here = r.c.workspaces.get({ workspace: asWorkspace(at) });
		if (here !== undefined) {
			roles.push({ workspace: here.workspace, place: here.name, thing: null, role, extras });
			continue;
		}
		const placed = r.c.places.get({ thing: asThing(at) });
		const thing = r.c.things.get({ thing: asThing(at) });
		const where = placed === undefined ? undefined : r.c.workspaces.get({ workspace: placed.workspace });
		if (thing === undefined || where === undefined) continue;
		roles.push({
			workspace: where.workspace,
			place: where.name,
			thing: { thing: thing.thing, name: thing.name },
			role,
			extras,
		});
	}
	return roles;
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
