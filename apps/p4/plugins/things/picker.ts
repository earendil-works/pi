// What the people picker offers (decision 110; target §10, §14): the persons, groups and named agents present, not
// hidden, in every workspace where the caller is present as more than a guest (`seesPeople`), inheritance and hides
// included, plus, for a put-in into a workspace, the groups that workspace manages, also when they are put in nowhere
// (a taken-out Guests group is put back so); the owner every person and group, and the agents as anyone else gets
// them. Anyone else comes by an invite link. Everyone here and the agents are no one to put in. One rule, read by key
// (`AccessRules.offering`, `offers`): `offers`, the check a put-in and an added member run at their write's turn
// (`tx.check`, over the caches through the step), and the rows a picker shows: a pick no longer offered is refused by
// the check.
//
// A picker's rows by purpose: "people", every person and group offered (a few hundred at most: no index walk), and
// "inviteGroup", the groups an invite from here may join (`inviteGroupRows`): whole lists the World keeps live
// (`pickerList`, asked again by every commit that changes who is present anywhere, the page filtering by words);
// the agents never a whole list (a session's agent for every session the caller sees people in: tens of thousands),
// but read now a page at a time (`agentsPage`) along the session lines (those of workspace kinds that put in their
// named agent) newest first, or by folded name from what is searched (the workspaces' ordered cache indexes), each
// line's agent checked by key, the walk going on from where it stopped; a name searched matches only the agents the
// reader may name (an agent offered but not named is in the list unsearched only: its session's name is no field the
// reader sees).

import type { EpochMs, GroupId, ManagedByKey, PartyKey, PersonId, WorkspaceId } from "@earendil-works/p4/v1";
import type { Asks } from "./access-rules.ts";
import type { Reads, WorkspaceLine } from "./caches.ts";
import type { Asker } from "./callers.ts";
import { type Caller, type ManagedBy, managedByKey, type Party, partyKey, partyOf, sessionOf } from "./contract.ts";
import { foldName } from "./fold.ts";
import { labelOf } from "./labels.ts";
import type { ListReads } from "./list-rows.ts";
import type { PickerRow } from "./lists.ts";
import { isNamedParty } from "./rules.ts";
import { NO_PARENT } from "./tables.ts";
import type { Computed } from "./world-rows.ts";

/**
 * Whether the picker offers `caller` the party `party` in `workspace` (none: a group's page): an owner any person or
 * group that exists (read by key: what the owner's list holds); a group `workspace` manages; else a party present
 * where the caller sees people (`AccessRules.offers`: keyed reads, never the tree below the caller).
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
	if (!isNamedParty(key)) return false;
	if (workspace !== undefined && party.kind === "group" && managesGroup(reads, workspace, party.group)) return true;
	return asks.offers(asks.offering(asks.who(caller)), key);
}

/** Whether `workspace` manages group `group` (one of its own groups, its Guests group among them). */
export function managesGroup(reads: Reads, workspace: WorkspaceId, group: GroupId): boolean {
	return reads.groups.get({ group })?.managedByKey === managedByKey({ kind: "workspace", workspace });
}

/** Which whole picker (`PickerList`): its purpose, in which workspace, for whom. */
export type PickerSource = {
	readonly workspace: WorkspaceId;
	readonly asker: Asker;
	readonly purpose: "people" | "inviteGroup";
};

/** Which agents' page (`AgentsPicker`): in which workspace, for whom, what was searched (as typed). */
export type AgentsSource = { readonly workspace: WorkspaceId; readonly caller: Caller; readonly query: string };

/** Where an agents' walk stopped: the last session line it read, by the walk's order (see `agentsPage`). */
export type PickCursor = { readonly workspace: WorkspaceId; readonly sort: string; readonly touchedAt: EpochMs };

/** A page of the agents: those found, and where its walk stopped (`undefined`: nothing follows). */
export type Picked = { readonly rows: PickerRow[]; readonly next: PickCursor | undefined };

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
	const offering = who.everything ? undefined : r.rules.offering(who);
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
 * managed by `workspace` or a workspace above it whose manager check they pass (Manage people at the managing
 * workspace itself, a keyed check at each: O(depth)), for an owner also those `people` manage; a share's, a
 * provider's or a plugin's never.
 */
export function inviteGroupRows(r: ListReads, workspace: WorkspaceId, asker: Asker): PickerRow[] {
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
	return { partyKey: partyKey(party), party, name, unnamed: false, rank: 0 };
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
	return { partyKey: partyKey(party), party, name, unnamed: false, rank: 0 };
}

/**
 * A page of the session lines' agents `source`'s caller is offered (see the file's head): along each session kind's
 * lines by folded name from the query (its folded text a prefix of the name), or newest first for no query, from
 * after `after`, merged across the kinds in that order, until `count` are found; where it stopped.
 */
export function agentsPage(
	r: ListReads,
	source: AgentsSource,
	after: PickCursor | undefined,
	count: number,
	counted: () => void,
): Picked {
	const prefix = foldName(source.query.trim());
	const byName = prefix !== "";
	const order = byName ? NAME_ORDER : ACTIVITY_ORDER;
	const who = r.rules.who(source.caller);
	const offering = r.rules.offering(who);
	const heads: { readonly lines: readonly WorkspaceLine[]; at: number }[] = [];
	const catalog = r.rules.catalog();
	for (const kind of catalog.kinds) {
		if (kind.kind !== "workspace" || catalog.workspaceKind(kind.name)?.agent !== true) continue;
		const lines = byName
			? r.c.workspaces.ordered("byName").rows(kind.name)
			: r.c.workspaces.ordered("byActivity").rows(kind.name);
		const start = after ?? { workspace: BEFORE_EVERY_LINE, sort: prefix, touchedAt: NEWEST };
		heads.push({ lines, at: firstAfter(lines, start, order, after !== undefined) });
	}
	const rows: PickerRow[] = [];
	let last: WorkspaceLine | undefined;
	for (;;) {
		let next: (typeof heads)[number] | undefined;
		for (const head of heads) {
			const line = head.lines[head.at];
			if (line === undefined || (byName && !line.sort.startsWith(prefix))) continue;
			if (next === undefined || order(line, next.lines[next.at]!) < 0) next = head;
		}
		if (next === undefined) return { rows, next: undefined };
		if (rows.length === count) return { rows, next: cursorOf(last!, byName) };
		const line = next.lines[next.at++]!;
		last = line;
		counted();
		const party: Party = { kind: "agent", session: sessionOf(line.workspace) };
		const key = partyKey(party);
		if (!r.rules.offers(offering, key)) continue;
		const label = labelOf(r, party, who) ?? UNNAMED;
		// The walk went by the session's own name; a reader who may not name it searched nothing it sees.
		if (byName && label.unnamed) continue;
		rows.push({
			partyKey: key,
			party,
			name: label.label,
			unnamed: label.unnamed,
			rank: byName ? 0 : -line.touchedAt,
		});
	}
}

const UNNAMED = { label: "", unnamed: true } as const;

/** A walk's start: before every line by id, and newer than every line (no time is later). */
const BEFORE_EVERY_LINE = "" as WorkspaceId;
const NEWEST = Number.POSITIVE_INFINITY as EpochMs;

/** A cursor by name compares no time: one that orders nothing. */
const NO_TIME = 0 as EpochMs;

/**
 * A session line's place in a walk, as the page gets it: only what its order compares (by name: the folded name a
 * named row shows; newest first: the activity and the id, never the folded name of an agent shown unnamed).
 */
const cursorOf = ({ workspace, sort, touchedAt }: WorkspaceLine, byName: boolean): PickCursor =>
	byName ? { workspace, sort, touchedAt: NO_TIME } : { workspace, sort: "", touchedAt };

// The two orders below restate the workspaces' ordered cache indexes' (`caches.ts`: `byName`, the folded name then the
// key ascending; `byActivity`, the activity then the key, both descending): a walk's start and cursor are found in
// those arrays by them, so they must agree (pinned by the picker's test).

/** The order of a kind's lines by folded name (`byName`: the name, then the id). */
export function NAME_ORDER(a: PickCursor, b: PickCursor): number {
	return a.sort < b.sort
		? -1
		: a.sort > b.sort
			? 1
			: a.workspace < b.workspace
				? -1
				: a.workspace > b.workspace
					? 1
					: 0;
}

/** The order of a kind's lines newest first (`byActivity`: the activity, then the id, both descending). */
export function ACTIVITY_ORDER(a: PickCursor, b: PickCursor): number {
	if (a.touchedAt !== b.touchedAt) return b.touchedAt - a.touchedAt;
	return a.workspace > b.workspace ? -1 : a.workspace < b.workspace ? 1 : 0;
}

/**
 * The index of the first of `lines` (in `order`) after `from` (`strictly`: a cursor, the line read last) or at or
 * after it (the start: a prefix, the newest): a binary search.
 */
function firstAfter(
	lines: readonly WorkspaceLine[],
	from: PickCursor,
	order: (a: PickCursor, b: PickCursor) => number,
	strictly: boolean,
): number {
	let low = 0;
	let high = lines.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		const c = order(lines[mid]!, from);
		if (c < 0 || (strictly && c === 0)) low = mid + 1;
		else high = mid;
	}
	return low;
}
