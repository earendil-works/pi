// What the people picker offers (target §10, §14): the persons, groups and sessions' agents with a role in a workspace
// where the caller is present (a role there: rows come down, None rows and Private places stop them), plus, for a role
// in a workspace, the groups that workspace manages, also when they have a role nowhere; an owner every person and
// group, and the agents as anyone else gets them. Anyone else comes by an invite link. One rule, read by key
// (`AccessRules.offering`, `offers`): `offers`, the check `setRole` and an added member run at their write's turn
// (`tx.check`, over the caches through the step), and the rows a picker shows: a pick no longer offered is refused by
// the check.
//
// A picker's rows by purpose: "people", every person and group offered (a few hundred at most: no index walk), and
// "inviteGroup", the groups an invite from here may join (`inviteGroupRows`): whole lists the World keeps live
// (`pickerList`, asked again by every commit that changes who is present anywhere, the page filtering by words).
// The sessions' agents (`agentsList`) are a live World view too, but paged on the wire (tens of thousands in a team):
// found from the caller's own places (the agents' rows on the workspaces on their paths from Pi and below them), never
// by walking every session, each offered by its own rows (`offersByRows`: no walk per place of the caller's); newest
// first, or by folded name from what is searched; a name searched matches only the agents the reader may name (an
// agent offered but not named is in the list unsearched only: its session's name is no field the reader sees).

import type { GroupId, ManagedByKey, PartyKey, PersonId, WorkspaceId } from "@earendil-works/p4/v1";
import type { Asks, Who } from "./access-rules.ts";
import type { Reads } from "./caches.ts";
import {
	AGENT_KEY_PREFIX,
	type Caller,
	type ManagedBy,
	managedByKey,
	type Party,
	partyKey,
	partyOf,
} from "./contract.ts";
import { foldName } from "./fold.ts";
import { labelOf } from "./labels.ts";
import type { ListReads } from "./list-rows.ts";
import type { AgentPickRow, PickerRow } from "./lists.ts";
import { NO_PARENT } from "./tables.ts";
import type { Computed } from "./world-rows.ts";

/**
 * Whether the picker offers `caller` the party `party` in `workspace` (none: a group's page): an owner any person or
 * group that exists (read by key: what the owner's list holds); a group `workspace` manages; else a party with a role
 * where the caller has one (`AccessRules.offers`: keyed reads, never the tree below the caller).
 */
export function offers(
	asks: Asks,
	{ workspace, caller, party }: { readonly workspace?: WorkspaceId; readonly caller: Caller; readonly party: Party },
): boolean {
	const reads = asks.reads;
	const owner = caller.kind === "person" && reads.persons.get({ person: caller.person })?.owner === 1;
	if (owner && party.kind === "person") return reads.persons.get({ person: party.person }) !== undefined;
	if (owner && party.kind === "group") return reads.groups.get({ group: party.group }) !== undefined;
	const key = partyKey(party);
	if (workspace !== undefined && party.kind === "group" && managesGroup(reads, workspace, party.group)) return true;
	return asks.offers(asks.offering(asks.who(caller)), key);
}

/** Whether `workspace` manages group `group` (one of its own groups). */
export function managesGroup(reads: Reads, workspace: WorkspaceId, group: GroupId): boolean {
	return reads.groups.get({ group })?.managedByKey === managedByKey({ kind: "workspace", workspace });
}

/** Which whole picker (`PickerList`): its purpose, in which workspace, for whom. */
export type PickerSource = {
	readonly workspace: WorkspaceId;
	readonly asker: Caller;
	readonly purpose: "people" | "inviteGroup";
};

/** Which agents list (`AgentsPicker`): in which workspace, for whom, what was searched (as typed). */
export type AgentsSource = { readonly workspace: WorkspaceId; readonly asker: Caller; readonly query: string };

/**
 * The rows of `source`'s picker, whole (see the file's head), and a party's row by key over the same offering (a
 * name's change patches it). Counted: `counted`, each person or group line read.
 */
export function pickerList(r: ListReads, source: PickerSource, counted: () => void): Computed<PickerRow> {
	const { workspace, asker, purpose } = source;
	if (purpose === "inviteGroup") {
		const rows = inviteGroupRows(r, workspace, asker);
		const byKey = new Map(rows.map((row) => [row.partyKey, row]));
		// A picker is keyed by party keys.
		return { rows, rowOf: (key) => (byKey.has(key as PartyKey) ? groupRowOf(r, key as PartyKey) : undefined) };
	}
	const who = r.rules.who(asker);
	// An owner every person and group; anyone else what the rule offers them, the topmost of their places found once.
	const offering = who.entries?.owner === true ? undefined : r.rules.offering(who);
	const offered = (key: PartyKey) => offering === undefined || r.rules.offers(offering, key);
	const rowOf = (key: PartyKey): PickerRow | undefined => {
		const party = partyOf(key);
		if (party.kind === "person") return offered(key) ? personRowOf(r, party.person) : undefined;
		if (party.kind !== "group") return undefined;
		// A workspace's own groups for a put-in there, also put in nowhere.
		return managesGroup(r.c, workspace, party.group) || offered(key) ? groupRowOf(r, key) : undefined;
	};
	const rows: PickerRow[] = [];
	for (const { person, name } of r.c.persons.rows()) {
		counted();
		if (offered(partyKey({ kind: "person", person }))) rows.push(personRow(person, name));
	}
	for (const { group, name } of r.c.groups.rows()) {
		counted();
		if (managesGroup(r.c, workspace, group) || offered(partyKey({ kind: "group", group })))
			rows.push(groupRow(group, name));
	}
	// A picker is keyed by party keys.
	return { rows, rowOf: (key) => rowOf(key as PartyKey) };
}

/**
 * The groups an invite from `workspace` may join, for `asker` (`PickerList`'s `inviteGroup`; target §10): those
 * managed by `workspace` or a workspace above it whose manager check they pass (Share, Admin, at the managing
 * workspace: O(depth) walks, memoized), for an owner also those `people` manage; a provider's or a plugin's never.
 */
export function inviteGroupRows(r: ListReads, workspace: WorkspaceId, asker: Caller): PickerRow[] {
	const who = r.rules.who(asker);
	const managers: ManagedByKey[] = [];
	for (let at = workspace; at !== NO_PARENT; at = r.c.workspaces.get({ workspace: at })?.parent ?? NO_PARENT) {
		const by: ManagedBy = { kind: "workspace", workspace: at };
		if (r.rules.manages(by, who, new Set())) managers.push(managedByKey(by));
	}
	if (who.entries?.owner === true) managers.push(managedByKey({ kind: "people" }));
	const rows: PickerRow[] = [];
	for (const key of managers) {
		for (const { group, name } of r.c.groups.index("ofManager").get(key).values()) rows.push(groupRow(group, name));
	}
	return rows;
}

/** A group's picker row. */
export function groupRow(group: GroupId, name: string): PickerRow {
	const party = { kind: "group", group } as const;
	return { partyKey: partyKey(party), party, name, unnamed: false };
}

/** Person `person`'s picker row now (`undefined`: gone). */
function personRowOf(r: ListReads, person: PersonId): PickerRow | undefined {
	const row = r.c.persons.get({ person });
	return row === undefined ? undefined : personRow(person, row.name);
}

/** The picker row of group key `key` now (`undefined`: gone). */
function groupRowOf(r: ListReads, key: PartyKey): PickerRow | undefined {
	const party = partyOf(key);
	if (party.kind !== "group") return undefined;
	const row = r.c.groups.get({ group: party.group });
	return row === undefined ? undefined : groupRow(party.group, row.name);
}

/** A person's picker row. */
function personRow(person: PersonId, name: string): PickerRow {
	const party: Party = { kind: "person", person };
	return { partyKey: partyKey(party), party, name, unnamed: false };
}

/**
 * The agents `source`'s caller is offered, whole for the World's view (paged on the wire), and an agent's row by key
 * (a session made, gone, renamed or active patches it): candidates are the agents with a row of their own on a
 * workspace on the caller's places' paths from Pi or below them (a row on a thing never makes its party present at a
 * workspace: none is read), so a session outside the caller's reach is never read, each checked by the rule `setRole`
 * checks, by its own rows (`offersByRows`: no walk per topmost place of the caller's, of whom an Admin of many
 * projects has many); with a query only the named ones whose session's folded name starts with it. Counted: `counted`,
 * each agents' row read.
 */
export function agentsList(r: ListReads, source: AgentsSource, counted: () => void): Computed<AgentPickRow> {
	const prefix = foldName(source.query.trim());
	const who = r.rules.who(source.asker);
	const offering = r.rules.offering(who);
	// Each agent's offer as this computation found it: the World patches its rows only while nothing it read changed (a
	// presence change asks it whole), so a patch (a session active, renamed, made or gone) walks for no offer again.
	const offers = new Map<PartyKey, boolean>();
	const offered = (key: PartyKey) => {
		let known = offers.get(key);
		if (known === undefined) {
			known = r.rules.offersByRows(offering, key);
			offers.set(key, known);
		}
		return known;
	};
	const rowOf = (key: PartyKey) => agentRowOf(r, offered, who, key, prefix);
	const rows: AgentPickRow[] = [];
	const seen = new Set<PartyKey>();
	const visited = new Set<WorkspaceId>();
	const place = (workspace: WorkspaceId) => {
		if (visited.has(workspace)) return;
		visited.add(workspace);
		for (const { partyKey: key } of r.c.roles.index("here").get(workspace).values()) {
			if (!key.startsWith(AGENT_KEY_PREFIX) || seen.has(key)) continue;
			seen.add(key);
			counted();
			const row = rowOf(key);
			if (row !== undefined) rows.push(row);
		}
	};
	for (const root of offering.roots) {
		// A row above a root comes down to it: its path from Pi, then everything below it.
		for (let at = root.parent; at !== NO_PARENT; at = r.c.workspaces.get({ workspace: at })?.parent ?? NO_PARENT)
			place(at);
		for (const line of r.c.workspaces.index("under").get(root.pathText).values()) place(line.workspace);
	}
	// A whole agents list is keyed by party keys.
	return { rows, rowOf: (key) => rowOf(key as PartyKey) };
}

/**
 * Agent party `key`'s row, searched by folded `prefix` (`""`: newest first), or `undefined`: no live session of a kind
 * putting in its agent, not matching (a name searched matches only the agents the reader may name: an unnamed one's
 * session name is no field they see), or not `offered` (asked last: the walks).
 */
function agentRowOf(
	r: ListReads,
	offered: (key: PartyKey) => boolean,
	who: Who,
	key: PartyKey,
	prefix: string,
): AgentPickRow | undefined {
	const party = partyOf(key);
	if (party.kind !== "agent") return undefined;
	// A session's agents' party names the session, whose workspace id is the same id.
	const line = r.c.workspaces.get({ workspace: party.session as string as WorkspaceId });
	if (line === undefined || r.rules.catalog().workspaceKind(line.kind)?.agent !== true) return undefined;
	if (prefix !== "" && !line.sort.startsWith(prefix)) return undefined;
	if (!offered(key)) return undefined;
	const label = labelOf(r, party, who) ?? UNNAMED;
	const shown = { partyKey: key, party, name: label.label, unnamed: label.unnamed };
	if (prefix === "") return { ...shown, rank: -line.touchedAt, sort: "" };
	if (label.unnamed) return undefined;
	return { ...shown, rank: 0, sort: line.sort };
}

const UNNAMED = { label: "", unnamed: true } as const;
