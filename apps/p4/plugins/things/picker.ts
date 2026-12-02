// What the Manage people picker offers (decision 110; target §10, §14): the persons, groups and named agents present,
// not hidden, in every workspace where the caller is present as more than a guest (`seesPeople`), inheritance and
// hides included, plus, for a put-in into a workspace, the groups that workspace manages, also when they are put in
// nowhere (a taken-out Guests group is put back so); the owner every person and group. Anyone else comes by an invite
// link. Everyone here and the agents are no one to put in. The picker's list is the World's (`picker-offers.ts`);
// here is `offers`, the check a put-in and an added member run at their write's turn (`tx.check`, over the caches
// through the step: `access-rules.ts`), which never reads the list.

import type { Asks } from "./access-rules.ts";
import type { Reads } from "./caches.ts";
import { type Caller, managedByKey, type Party, partyKey } from "./contract.ts";
import { isNamedParty } from "./rules.ts";

/**
 * Whether the picker offers `caller` the party `party` in `workspace` (none: a group's page): an owner any person or
 * group that exists (read by key: what the owner's list holds); anyone else a group `workspace` manages, or a party
 * present where they see people, read only where the party can meet them (`meetings`), never the whole tree below
 * the caller.
 */
export function offers(
	asks: Asks,
	{ workspace, caller, party }: { readonly workspace?: string; readonly caller: Caller; readonly party: Party },
): boolean {
	const reads = asks.reads;
	if (caller.kind === "person" && reads.persons.get({ person: caller.person })?.owner === 1) {
		switch (party.kind) {
			case "person":
				return reads.persons.get({ person: party.person }) !== undefined;
			case "group":
				return reads.groups.get({ group: party.group }) !== undefined;
			default:
				// Not in the owner's list (persons and groups): an agent comes in through its session's workspace.
				return false;
		}
	}
	const key = partyKey(party);
	if (!isNamedParty(key)) return false;
	if (workspace !== undefined && party.kind === "group" && managesGroup(reads, workspace, party.group)) return true;
	const meets = asks.meetings(keysOf(reads, caller), key);
	return meets.size > 0 && asks.offered(meets, caller).has(key);
}

/** Whether `workspace` manages group `group` (one of its own groups, its Guests group among them). */
export function managesGroup(reads: Reads, workspace: string, group: string): boolean {
	return reads.groups.get({ group })?.managedByKey === managedByKey({ kind: "workspace", workspace });
}

/** The party keys `caller` counts as where they are put in: their person and groups, or their agent. */
function keysOf(reads: Reads, caller: Caller): string[] {
	switch (caller.kind) {
		case "person": {
			const groups = new Set<string>();
			for (const { group } of reads.groupMembers.index("byPerson").get(caller.person).values()) groups.add(group);
			return [partyKey(caller), ...[...groups].map((group) => partyKey({ kind: "group", group }))];
		}
		case "agent":
			return [partyKey(caller)];
		case "server":
			return [];
	}
}
