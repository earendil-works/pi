// Every group in the Pi as the owners' All groups lists it (target §10, §20 "This Pi"; `AllGroups`): each group with
// who manages it (a workspace, by name; the owners, a provider or a plugin), and how many persons are its members (a
// person in it through several sources counted once). Whole and live: the World asks it again when a group, a member,
// a name or a workspace changes (`world.ts`). Read from the groups' and members' caches, one pass over the groups and
// a keyed read of each one's members: no walk of anything else.

import type { PersonId } from "@earendil-works/p4/v1";
import type { Caller } from "./contract.ts";
import type { ListReads } from "./list-rows.ts";
import type { PiGroupRow } from "./lists.ts";
import type { Computed } from "./world-rows.ts";

/** Which All groups list: for whom (an owner; the object admits no one else). */
export type AllGroupsSource = { readonly asker: Caller };

/** Every group in the Pi with its manager and its members' count (see the file's head). */
export function allGroups(r: ListReads, _source: AllGroupsSource): Computed<PiGroupRow> {
	const rows: PiGroupRow[] = [];
	for (const { group, name, managedBy } of r.c.groups.rows()) {
		const persons = new Set<PersonId>();
		for (const { person } of r.c.groupMembers.index("byGroup").get(group).values()) persons.add(person);
		const place =
			managedBy.kind === "workspace" ? (r.c.workspaces.get({ workspace: managedBy.workspace })?.name ?? "") : "";
		rows.push({ group, name, managedBy, place, members: persons.size });
	}
	// Not patched by key: asked again whole (`world.ts`).
	return { rows, rowOf: () => undefined };
}
