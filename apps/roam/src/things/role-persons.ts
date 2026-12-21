// The persons with a role (`RolePersons`, server code): those with a role row giving a rung at a live place at or below
// a workspace (on the workspace or on a thing there), directly or through a group they are in, and the owners. Whole
// and live: one of the World's sources (`rolePersons`), filed at the workspace and asked again as the Pi-wide lists
// are (`world.ts`), from the caches: every person and group read once. Computed only while held.

import type {
	FacetHost,
	FollowAttachment,
	GroupId,
	PartyKey,
	PersonId,
	PiRoamPrincipal,
	Watchable,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { placeOf } from "./all-people.ts";
import { SERVER } from "./callers.ts";
import { AccessHandles, attachToWorld, RolePersons } from "./contract.server.ts";
import { partyKey } from "./contract.ts";
import type { ListReads } from "./list-rows.ts";
import { NO_PARENT } from "./tables.ts";

/** Serves `RolePersons` on `host`, following the World the store contributes. */
export function serveRolePersons(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RolePersons, ({ workspace }, self) => {
		const handles = self.registry(AccessHandles);
		self.retryOn(handles);
		const source = { kind: "rolePersons", workspace, asker: SERVER } as const;
		return {
			persons: self.follow<PersonId[]>((observer, ctx) =>
				attachToWorld(
					handles,
					// The World's value of a `rolePersons` source is `rolePersons`'s: person ids.
					async (handle) =>
						(await handle.value(source, observer, ctx)) as FollowAttachment<PersonId[]> | undefined,
					ctx,
				),
			) as Watchable<PersonId[]>,
		};
	});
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
