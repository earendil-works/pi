// Where a party may be named (target §8, §10, §11): a workspace-managed group only at or below its managing workspace
// (decision 162), in a put-in, a tick row or an invite (a workspace's Guests group too: its rows are capped by
// Everyone's where they are read, `rules.ts`); management ticks never to the Agents row (decision 164); an owner's
// Manage ticks never withheld. Each check reads the caches by key at the write's turn (a checked write's step check
// through `read`, a server write's body over the store's caches: it holds the store's line) and throws `invalid` with a
// message people see.

import { invalid, type ThingOrWorkspaceId, type WorkspaceId } from "@earendil-works/p4/v1";
import type { Reads } from "./caches.ts";
import { type ManagedBy, type Party, partyKey } from "./contract.ts";
import { messages } from "./messages.ts";
import { NO_PARENT } from "./tables.ts";
import { isManagementTick } from "./workspace.ts";

/** The caches the checks read. */
export type PlacementReads = Pick<Reads, "groups" | "persons" | "workspaces">;

/** What a tick row says, as the checks read it: where, on what, for whom, which tick, given or withheld. */
export type TickRowArgs = {
	readonly workspace: WorkspaceId;
	readonly thing: ThingOrWorkspaceId;
	readonly party: Party;
	readonly tick: string;
	readonly gives: boolean;
};

/**
 * Where `party` stands in `workspace`, for a put-in or a row written there (decision 162): `placementOfGroup` on its
 * row for a group (one keyed read); `free` for any other party and for a group no row has (no one's to check).
 */
export function placementOf(c: PlacementReads, workspace: WorkspaceId, party: Party): Placement {
	if (party.kind !== "group") return FREE;
	const group = c.groups.get({ group: party.group });
	return group === undefined ? FREE : placementOfGroup(c, workspace, group);
}

/**
 * Where the group `group` (its row, already read) stands in `workspace`: `outside` when a workspace manages it and that
 * workspace is not on `workspace`'s path (one keyed read of the line); `guests` for a workspace's Guests group (an
 * outside group a workspace manages) usable there; `free` otherwise.
 */
export function placementOfGroup(c: PlacementReads, workspace: WorkspaceId, group: GroupPlaced): Placement {
	if (group.managedBy.kind !== "workspace") return FREE;
	if (!onPath(c, workspace, group.managedBy.workspace)) return OUTSIDE;
	return isGuestsGroup(group) ? GUESTS : FREE;
}

/** Whether `group` (its row) is a workspace's own Guests group: an outside group a workspace manages (target §10). */
export function isGuestsGroup(
	group: GroupPlaced,
): group is GroupPlaced & { readonly managedBy: Extract<ManagedBy, { readonly kind: "workspace" }> } {
	return group.outside && group.managedBy.kind === "workspace";
}

/** Whether `group` (its row) is `workspace`'s own Guests group: the one its guest links bring guests into. */
export function isGuestsGroupOf(group: GroupPlaced, workspace: WorkspaceId): boolean {
	return isGuestsGroup(group) && group.managedBy.workspace === workspace;
}

/** Whether `ancestor` is `workspace` or above it: a keyed walk up its lines (O(depth)); none for no line. */
function onPath(c: PlacementReads, workspace: WorkspaceId, ancestor: string): boolean {
	for (let at = workspace; at !== NO_PARENT; ) {
		const line = c.workspaces.get({ workspace: at });
		if (line === undefined) return false;
		if (at === ancestor) return true;
		at = line.parent;
	}
	return false;
}

/** What `placementOfGroup` reads of a group's row. */
export type GroupPlaced = { readonly managedBy: ManagedBy; readonly outside: boolean };

/** Where a party stands in a workspace (see `placementOf`). */
export type Placement = { readonly kind: "free" | "guests" | "outside" };

const FREE: Placement = { kind: "free" };
const GUESTS: Placement = { kind: "guests" };
const OUTSIDE: Placement = { kind: "outside" };

/**
 * Throws unless `party` may be put into `workspace` or named by a row written there (`placementOf`: a group a
 * workspace manages only at or below it). Answers whether the party is a workspace's Guests group.
 */
export function placeParty(c: PlacementReads, workspace: WorkspaceId, party: Party): { readonly guests: boolean } {
	const placement = placementOf(c, workspace, party);
	if (placement.kind === "outside") throw outsideSubtree(party, workspace);
	return { guests: placement.kind === "guests" };
}

/** The refusal of `party`, a group a workspace manages, where that workspace is not on `workspace`'s path. */
export function outsideSubtree(party: Party, workspace: WorkspaceId): Error {
	return invalid("args", `things: ${partyKey(party)} is managed by another workspace: not usable in ${workspace}`, {
		message: messages.message("groupOutsideSubtree"),
	});
}

/**
 * Why the tick row `row` (given or withheld) may not be written (`undefined`: it may): its party placed (a
 * workspace-managed group only at or below its manager; a Guests group's rows too, capped by Everyone's where they are
 * read); on a workspace's own line, a management tick never given to the Agents row, and an owner's Manage ticks never
 * withheld (one keyed read of the person).
 */
export function tickRowRefusal(c: PlacementReads, row: TickRowArgs): Error | undefined {
	const { workspace, thing, party, tick, gives } = row;
	const placement = placementOf(c, workspace, party);
	if (placement.kind === "outside") return outsideSubtree(party, workspace);
	if (thing !== workspace) return undefined;
	if (gives && party.kind === "agents" && isManagementTick(tick)) {
		return invalid("args", `things: ${tick} goes to a person, a group or one session's agent, never the agents`, {
			message: messages.message("managementToNamed"),
		});
	}
	if (
		!gives &&
		tick === "manageTicks" &&
		party.kind === "person" &&
		c.persons.get({ person: party.person })?.owner === 1
	) {
		return invalid("args", `things: an owner's Manage ticks can't be withheld`, {
			message: messages.message("ownerManageTicks"),
		});
	}
	return undefined;
}
