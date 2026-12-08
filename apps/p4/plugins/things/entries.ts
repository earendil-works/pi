// What the rules read about one workspace and one person, from the things store's caches (`caches.ts`): a workspace's
// entries (its line, the things living there and its switches: three keyed reads) and a person's (the owner flag and
// their groups).

import type { ItemKey, KindName, PartyKey, PersonId, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import type { Reads } from "./caches.ts";
import { partyKey } from "./contract.ts";
import type { WorkspaceEntries } from "./rules.ts";

/** A person's entries: the owner flag, and the party keys of their groups. */
export type PersonEntries = { readonly owner: boolean; readonly groups: readonly PartyKey[] };

/** The entries of workspace `workspace` from the caches now (`undefined`: it does not exist). */
export function entriesOf(c: Reads, workspace: WorkspaceId): WorkspaceEntries | undefined {
	const line = c.workspaces.get({ workspace });
	if (line === undefined) return undefined;
	const things = new Map<ThingId, KindName>();
	for (const { thing, kind } of c.places.index("here").get(workspace).values()) things.set(thing, kind);
	const switches = new Map<ItemKey, boolean>();
	for (const row of c.switches.index("here").get(workspace).values()) switches.set(row.itemKey, row.shown);
	return { workspace, kind: line.kind, parent: line.parent, showsThings: line.showsThings, things, switches };
}

/** Person `person`'s entries from the caches now: the owner flag, and their groups (each group that exists, once). */
export function personOf(c: Reads, person: PersonId): PersonEntries {
	return { owner: c.persons.get({ person })?.owner === 1, groups: groupsOf(c, person) };
}

/** The party keys of person `person`'s groups from the caches now (each group that exists, once). */
export function groupsOf(c: Reads, person: PersonId): readonly PartyKey[] {
	const groups = new Set<PartyKey>();
	for (const { group } of c.groupMembers.index("byPerson").get(person).values()) {
		if (c.groups.get({ group }) !== undefined) groups.add(partyKey({ kind: "group", group }));
	}
	return [...groups];
}
