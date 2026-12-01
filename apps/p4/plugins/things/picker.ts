// What the Manage people picker offers (decision 110; main's, carried): the parties present in the workspace it is
// used in, and in every workspace where the caller is present, inheritance and hides included (the World's rules over
// its caches), never the whole directory but to the owner (every person and group, read whole in key order from the
// store, bounded by the Pi's people). Anyone else comes by an invite link. Persons, groups and named agents: everyone
// here and the agents are no one to put in. `offers` is the check a put-in and an added member run in the operation of
// their write.

import type { Context, Reference } from "@earendil-works/p4/v1";
import type { Caches } from "./caches.ts";
import type { ThingsStore } from "./contract.server.ts";
import { type Caller, type Party, partyKey, partyOf } from "./contract.ts";
import { readAll } from "./read-all.ts";
import type { Offered } from "./world.ts";

/** What the picker reads: the World's caches and meetings, and the store's directory (the owner's: every person). */
export type PickerReads = {
	readonly c: Caches;
	meetings(keys: readonly string[], party: string): ReadonlySet<string>;
	readonly q: Pick<Reference<typeof ThingsStore>, "persons" | "groups">;
};

/** One party the picker offers, with its name (an agent's: its session's). */
export type Offer = { readonly party: Party; readonly name: string };

/**
 * The party keys of the persons, groups and named agents `caller` is offered in `workspace`: an owner every person and
 * group (an owner skips presence, decision 78); anyone else what is present in the workspace and in every workspace
 * they are present in.
 */
export async function offeredTo(
	q: PickerReads,
	offered: Offered,
	{ workspace, caller }: { readonly workspace: string; readonly caller: Caller },
	context: Context,
): Promise<ReadonlySet<string>> {
	if (caller.kind === "person" && isOwner(q, caller.person)) return everyone(q, context);
	const at = whereFrom(q, keysOf(q, caller));
	const parties = new Set<string>();
	for (const party of await offered(workspace, at, caller, context)) if (NAMED.test(party)) parties.add(party);
	return parties;
}

/**
 * Whether the picker offers `caller` the party `party` in `workspace` (none: a group's page): an owner any person or
 * group that exists (read by key: what the owner's list holds), anyone else as `offeredTo` says, read only where the
 * party can meet them (`meetings`), never the whole tree below the caller.
 */
export async function offers(
	q: PickerReads,
	offered: Offered,
	{ workspace, caller, party }: { readonly workspace?: string; readonly caller: Caller; readonly party: Party },
	context: Context,
): Promise<boolean> {
	if (caller.kind === "person" && isOwner(q, caller.person)) {
		switch (party.kind) {
			case "person":
				return q.c.persons.get({ person: party.person }) !== undefined;
			case "group":
				return q.c.groups.get({ group: party.group }) !== undefined;
			default:
				// Not in the owner's list (persons and groups): an agent comes in through its session's workspace.
				return false;
		}
	}
	const key = partyKey(party);
	if (!NAMED.test(key)) return false;
	if (workspace !== undefined && (await offered(workspace, [], caller, context)).has(key)) return true;
	const meets = q.meetings(keysOf(q, caller), key);
	return meets.size > 0 && (await offered(undefined, meets, caller, context)).has(key);
}

/**
 * The persons, groups and named agents of `offered` (party keys) whose name has `text` in it (any case), with their
 * names, by name.
 */
export function namesOf(q: PickerReads, offered: ReadonlySet<string>, text: string): Offer[] {
	const found: Offer[] = [];
	for (const key of offered) {
		const party = partyOf(key);
		const name =
			party.kind === "person"
				? q.c.persons.get({ person: party.person })?.name
				: party.kind === "group"
					? q.c.groups.get({ group: party.group })?.name
					: party.kind === "agent"
						? q.c.workspaces.get({ workspace: party.session })?.name
						: undefined;
		if (name !== undefined) found.push({ party, name });
	}
	const wanted = text.toLowerCase();
	return found.filter(({ name }) => name.toLowerCase().includes(wanted)).sort((a, b) => a.name.localeCompare(b.name));
}

/** The party keys the picker offers: persons, groups, named agents (never everyone here or the agents). */
const NAMED = /^(person|group|agent)\//;

/** The party keys `caller` counts as where they are put in: their person and groups, or their agent. */
function keysOf(q: PickerReads, caller: Caller): string[] {
	switch (caller.kind) {
		case "person": {
			const groups = new Set<string>();
			for (const { group } of q.c.groupMembers.index("byPerson").get(caller.person).values()) groups.add(group);
			return [partyKey(caller), ...[...groups].map((group) => partyKey({ kind: "group", group }))];
		}
		case "agent":
			return [partyKey(caller)];
		case "server":
			return [];
	}
}

/** Whether person `person` has the owner flag. */
function isOwner(q: PickerReads, person: string): boolean {
	return q.c.persons.get({ person })?.owner === 1;
}

/** Every person and group (what the owner is offered), read whole in key order. */
async function everyone(q: PickerReads, context: Context): Promise<ReadonlySet<string>> {
	const offered = new Set<string>();
	for (const { person } of await readAll(q.q.persons.all, {}, context))
		offered.add(partyKey({ kind: "person", person }));
	for (const { group } of await readAll(q.q.groups.all, {}, context)) offered.add(partyKey({ kind: "group", group }));
	return offered;
}

/**
 * The workspaces a caller whose parties have keys `keys` may be present in (the picker's list): where one of them is
 * put in, and every workspace below; a line cut by a removal gives none.
 */
function whereFrom(q: PickerReads, keys: readonly string[]): ReadonlySet<string> {
	const candidates = new Set<string>();
	for (const key of keys) {
		for (const { workspace } of q.c.members.index("byParty").get(key).values()) {
			if (candidates.has(workspace)) continue;
			const line = q.c.workspaces.get({ workspace });
			if (line === undefined) continue;
			for (const below of q.c.workspaces.index("under").get(line.pathText).values()) candidates.add(below.workspace);
		}
	}
	return candidates;
}
