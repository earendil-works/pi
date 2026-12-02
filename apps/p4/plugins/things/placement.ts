// Where a party may be named (target §8, §10, §11): a workspace-managed group only at or below its managing workspace
// (decision 162), in a put-in, a tick row or an invite; a workspace's Guests group never by a tick row (its ticks are
// the kinds' guest ticks, not cells to edit); management ticks never to the Agents row (decision 164); an owner's
// Manage ticks never withheld. Each check reads by key inside the write's transaction and throws `invalid` with a
// message people see.

import { invalid, type TableOf, type Tx } from "@earendil-works/p4/v1";
import { type ManagedBy, type Party, partyKey } from "./contract.ts";
import { messages } from "./messages.ts";
import type { Groups, Persons } from "./people.ts";
import type { Workspaces } from "./tables.ts";
import { isManagementTick } from "./workspace.ts";

/** The tables the checks read. */
export type PlacementTables = {
	readonly groups: TableOf<typeof Groups>;
	readonly persons: TableOf<typeof Persons>;
	readonly workspaces: TableOf<typeof Workspaces>;
};

/** What a tick row says, as the checks read it: where, on what, for whom, which tick, given or withheld. */
export type TickRowArgs = {
	readonly workspace: string;
	readonly thing: string;
	readonly party: Party;
	readonly tick: string;
	readonly gives: boolean;
};

/**
 * Where `party` stands in `workspace`, for a put-in or a row written there (decision 162): `placementOfGroup` on its
 * row for a group (one keyed read); `free` for any other party and for a group no row has (no one's to check).
 */
async function placementOf(tx: Tx, t: PlacementTables, workspace: string, party: Party): Promise<Placement> {
	if (party.kind !== "group") return FREE;
	const group = await tx.get(t.groups, { group: party.group });
	return group === undefined ? FREE : placementOfGroup(tx, t, workspace, group);
}

/**
 * Where the group `group` (its row, already read) stands in `workspace`: `outside` when a workspace manages it and that
 * workspace is not on `workspace`'s path (one keyed read of the line); `guests` for a workspace's Guests group (an
 * outside group a workspace manages) usable there; `free` otherwise.
 */
export async function placementOfGroup(
	tx: Tx,
	t: PlacementTables,
	workspace: string,
	group: GroupPlaced,
): Promise<Placement> {
	if (group.managedBy.kind !== "workspace") return FREE;
	const line = await tx.get(t.workspaces, { workspace });
	if (line === undefined || !line.path.includes(group.managedBy.workspace)) return OUTSIDE;
	return group.outside ? GUESTS : FREE;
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
export async function placeParty(
	tx: Tx,
	t: PlacementTables,
	workspace: string,
	party: Party,
): Promise<{ readonly guests: boolean }> {
	const placement = await placementOf(tx, t, workspace, party);
	if (placement.kind === "outside") throw outsideSubtree(party, workspace);
	return { guests: placement.kind === "guests" };
}

/** The refusal of `party`, a group a workspace manages, where that workspace is not on `workspace`'s path. */
export function outsideSubtree(party: Party, workspace: string): Error {
	return invalid("args", `things: ${partyKey(party)} is managed by another workspace: not usable in ${workspace}`, {
		message: messages.message("groupOutsideSubtree"),
	});
}

/**
 * Throws unless the tick row `row` may be written (given or withheld): its party placed (`placeParty`), never a
 * Guests group; on a workspace's own line, a management tick never given to the Agents row, and an owner's Manage
 * ticks never withheld (one keyed read of the person).
 */
export async function checkTickRow(tx: Tx, t: PlacementTables, row: TickRowArgs): Promise<void> {
	const { workspace, thing, party, tick, gives } = row;
	if ((await placeParty(tx, t, workspace, party)).guests) {
		throw invalid("args", `things: ${workspace}'s Guests group gets the kinds' guest ticks, no rows of its own`, {
			message: messages.message("guestsNoCells"),
		});
	}
	if (thing !== workspace) return;
	if (gives && party.kind === "agents" && isManagementTick(tick)) {
		throw invalid("args", `things: ${tick} goes to a person, a group or one session's agent, never the agents`, {
			message: messages.message("managementToNamed"),
		});
	}
	if (!gives && tick === "manageTicks" && party.kind === "person") {
		if ((await tx.get(t.persons, { person: party.person }))?.owner === 1) {
			throw invalid("args", `things: an owner's Manage ticks can't be withheld`, {
				message: messages.message("ownerManageTicks"),
			});
		}
	}
}
