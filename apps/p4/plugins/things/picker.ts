// What the Manage people picker offers (decision 110, R18; main's, carried): the parties present in the workspace it is
// used in, and in every workspace where the caller is present, inheritance and hides included (read through the access
// index), never the whole directory but to the owner (every person and group, read whole in key order, bounded by
// the Pi's people). Anyone else comes by an invite link. Persons, groups and named agents: everyone here and the agents
// are no one to put in. `offers` is the check a put-in and an added member run in the operation of their write.

import type { Context } from "@earendil-works/p4/v1";
import type { Offered } from "./access.ts";
import { type Caller, type Party, partyKey, partyOf } from "./contract.ts";
import { type Read, readAll, whereFrom } from "./reader.ts";

/** What the picker reads of the store. */
export type PickerReads = Pick<Read, "groupMembers" | "workspaceMembers" | "workspaces" | "persons" | "things"> & {
	readonly groups: Read["groups"];
	readonly personNames: Read["personNames"];
};

/** One party the picker offers, with its name (an agent's: its session's). */
export type Offer = { readonly party: Party; readonly name: string };

/**
 * The party keys of the persons, groups and named agents `caller` is offered in `workspace` (none given: a group's
 * page): an owner every person and group (an owner skips presence, decision 78); anyone else what is present in the
 * workspace and in every workspace they are present in.
 */
export async function offeredTo(
	q: PickerReads,
	offered: Offered,
	{ workspace, caller }: { readonly workspace?: string; readonly caller: Caller },
	context: Context,
): Promise<ReadonlySet<string>> {
	if (caller.kind === "person" && (await isOwner(q, caller.person, context))) return everyone(q, context);
	const at = await whereFrom(q, await keysOf(q, caller, context), context);
	const parties = new Set<string>();
	for (const party of await offered(workspace, at, caller, context)) if (NAMED.test(party)) parties.add(party);
	return parties;
}

/**
 * Whether the picker offers `caller` the party `party` in `workspace` (none: a group's page): an owner any person or
 * group that exists (read by key: what the owner's list holds), anyone else as `offeredTo` says, read only where the party can meet them (`meetings`), never
 * the whole tree below the caller.
 */
export async function offers(
	q: PickerReads,
	offered: Offered,
	{ workspace, caller, party }: { readonly workspace?: string; readonly caller: Caller; readonly party: Party },
	context: Context,
): Promise<boolean> {
	if (caller.kind === "person" && (await isOwner(q, caller.person, context))) {
		switch (party.kind) {
			case "person":
				return (await q.persons.one.page({ person: party.person }, 1, context)).items.length > 0;
			case "group":
				return (await q.groups.one.page({ group: party.group }, 1, context)).items.length > 0;
			default:
				// Not in the owner's list (persons and groups): an agent comes in through its session's workspace.
				return false;
		}
	}
	const key = partyKey(party);
	if (!NAMED.test(key)) return false;
	if (workspace !== undefined && (await offered(workspace, [], caller, context)).has(key)) return true;
	const meets = await meetings(q, await keysOf(q, caller, context), key, context);
	return meets.size > 0 && (await offered(undefined, meets, caller, context)).has(key);
}

/**
 * The persons, groups and named agents of `offered` (party keys) whose name has `text` in it (any case), with their
 * names, by name.
 */
export async function namesOf(
	q: PickerReads,
	offered: ReadonlySet<string>,
	text: string,
	context: Context,
): Promise<Offer[]> {
	const persons: string[] = [];
	const groups: string[] = [];
	const sessions: string[] = [];
	for (const key of offered) {
		const party = partyOf(key);
		if (party.kind === "person") persons.push(party.person);
		else if (party.kind === "group") groups.push(party.group);
		else if (party.kind === "agent") sessions.push(party.session);
	}
	const found: Offer[] = [];
	for (const { person, name } of await readAll(q.personNames.ofIds, { persons }, context)) {
		found.push({ party: { kind: "person", person }, name });
	}
	for (const { group, name } of await readAll(q.groups.ofIds, { groups }, context)) {
		found.push({ party: { kind: "group", group }, name });
	}
	for (const { thing, name } of await readAll(q.things.ofIds, { things: sessions }, context)) {
		found.push({ party: { kind: "agent", session: thing }, name });
	}
	const wanted = text.toLowerCase();
	return found.filter(({ name }) => name.toLowerCase().includes(wanted)).sort((a, b) => a.name.localeCompare(b.name));
}

/** The party keys the picker offers: persons, groups, named agents (never everyone here or the agents). */
const NAMED = /^(person|group|agent)\//;

/**
 * Where the party with key `party` can be offered to a caller whose parties have keys `keys`: for each workspace a
 * party of the caller's is put in and each the party is put in, on one line, the deeper of the two. A party is present
 * below where it is put in only where it is present all the way down, and so is the caller; so if it is offered
 * anywhere below that workspace, it is there too.
 */
async function meetings(
	q: PickerReads,
	keys: readonly string[],
	party: string,
	context: Context,
): Promise<ReadonlySet<string>> {
	const roots = await linesOf(q, keys, context);
	const entries = await linesOf(q, [party], context);
	const meets = new Set<string>();
	for (const root of roots) {
		for (const entry of entries) {
			if (entry.pathText.startsWith(root.pathText)) meets.add(entry.workspace);
			else if (root.pathText.startsWith(entry.pathText)) meets.add(root.workspace);
		}
	}
	return meets;
}

/** The workspaces the parties with keys `keys` are put in, with their path texts (gone ones left out). */
async function linesOf(
	q: PickerReads,
	keys: readonly string[],
	context: Context,
): Promise<{ readonly workspace: string; readonly pathText: string }[]> {
	const lines = [];
	for (const key of keys) {
		for (const { workspace } of await readAll(q.workspaceMembers.where, { partyKey: key }, context)) {
			const [row] = await readAll(q.workspaces.one, { workspace }, context);
			if (row !== undefined) lines.push({ workspace, pathText: row.pathText });
		}
	}
	return lines;
}

/** The party keys `caller` counts as where they are put in: their person and groups, or their agent. */
async function keysOf(q: PickerReads, caller: Caller, context: Context): Promise<string[]> {
	switch (caller.kind) {
		case "person": {
			const groups = await readAll(q.groupMembers.ofPerson, { person: caller.person }, context);
			return [partyKey(caller), ...groups.map(({ group }) => partyKey({ kind: "group", group }))];
		}
		case "agent":
			return [partyKey(caller)];
		case "server":
			return [];
	}
}

/** Whether person `person` has the owner flag. */
async function isOwner(q: PickerReads, person: string, context: Context): Promise<boolean> {
	return (await q.persons.one.page({ person }, 1, context)).items[0]?.owner === true;
}

/** Every person and group (what the owner is offered), read whole in key order. */
async function everyone(q: PickerReads, context: Context): Promise<ReadonlySet<string>> {
	const offered = new Set<string>();
	for (const { person } of await readAll(q.persons.all, {}, context))
		offered.add(partyKey({ kind: "person", person }));
	for (const { group } of await readAll(q.groups.all, {}, context)) offered.add(partyKey({ kind: "group", group }));
	return offered;
}
