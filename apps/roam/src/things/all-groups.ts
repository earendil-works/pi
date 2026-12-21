// Every group in the Pi as the owners' All groups lists it (`AllGroups`, target §10, §20 "This Pi").
// Whole and live: the World asks it again when a group, a member, a name or a workspace changes. One pass over the
// groups' cache and a keyed read of each one's members: no walk of anything else.

import type { GroupId, PersonId } from "@earendil-works/pi-roam/v1";
import type { Caches } from "./caches.ts";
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
		const place =
			managedBy.kind === "workspace" ? (r.c.workspaces.get({ workspace: managedBy.workspace })?.name ?? "") : "";
		rows.push({ group, name, managedBy, place, members: groupMemberCount(r.c, group) });
	}
	// Not patched by key: asked again whole (`world.ts`).
	return { rows, rowOf: () => undefined };
}

/** Counts people in a group once each, including members enrolled by more than one source. */
export function groupMemberCount(c: Caches, group: GroupId): number {
	const persons = new Set<PersonId>();
	for (const { person } of c.groupMembers.index("byGroup").get(group).values()) persons.add(person);
	return persons.size;
}
