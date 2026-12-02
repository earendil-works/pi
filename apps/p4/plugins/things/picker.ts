// What the people picker offers (decision 110; target §10, §14): the persons, groups and named agents present, not
// hidden, in every workspace where the caller is present as more than a guest (`seesPeople`), inheritance and hides
// included, plus, for a put-in into a workspace, the groups that workspace manages, also when they are put in nowhere
// (a taken-out Guests group is put back so); the owner every person and group, and the agents as anyone else gets
// them. Anyone else comes by an invite link. Everyone here and the agents are no one to put in. One rule, read by key
// (`AccessRules.offering`, `offers`): `offers`, the check a put-in and an added member run at their write's turn
// (`tx.check`, over the caches through the step), and `picked`, the rows a picker shows (`PickerList`), built when it
// is held or searched and never followed: a pick no longer offered is refused by the check.
//
// A picker's rows by purpose: "people", every person and group offered (a few hundred at most: no index walk); "agents",
// never the whole offer (a session's agent for every session the caller sees people in: tens of thousands), but a page
// at a time along the session lines (those of workspace kinds that put in their named agent) newest first, or by
// folded name from what is searched (the workspaces' ordered cache indexes), each line's agent checked by key, the walk
// going on from where it stopped; a name searched matches only the agents the reader may name (an agent offered but not
// named is in the list unsearched only: its session's name is no field the reader sees); "inviteGroup", the groups an
// invite from here may join (`list-rows.ts`).

import type { Asks } from "./access-rules.ts";
import type { Reads, WorkspaceLine } from "./caches.ts";
import { type Caller, managedByKey, type Party, partyKey } from "./contract.ts";
import { foldName, matches, wordsOf } from "./fold.ts";
import { labelOf } from "./labels.ts";
import { groupRow, inviteGroupRows, type ListReads } from "./list-rows.ts";
import type { PickerRow } from "./lists.ts";
import { isNamedParty } from "./rules.ts";

/**
 * Whether the picker offers `caller` the party `party` in `workspace` (none: a group's page): an owner any person or
 * group that exists (read by key: what the owner's list holds); a group `workspace` manages; else a party present
 * where the caller sees people (`AccessRules.offers`: keyed reads, never the tree below the caller).
 */
export function offers(
	asks: Asks,
	{ workspace, caller, party }: { readonly workspace?: string; readonly caller: Caller; readonly party: Party },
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
export function managesGroup(reads: Reads, workspace: string, group: string): boolean {
	return reads.groups.get({ group })?.managedByKey === managedByKey({ kind: "workspace", workspace });
}

/** What a picker shows (`PickerList`): its purpose, in which workspace, for whom, and what was searched (as typed). */
export type PickSource = {
	readonly workspace: string;
	readonly caller: Caller;
	readonly purpose: "people" | "agents" | "inviteGroup";
	readonly query: string;
};

/** Where an agents' walk stopped: the last session line it read, by the walk's order (see `picked`). */
export type PickCursor = { readonly workspace: string; readonly sort: string; readonly touchedAt: number };

/** A picker's rows: those found, and where its walk stopped (`undefined`: nothing follows). */
export type Picked = { readonly rows: PickerRow[]; readonly next: PickCursor | undefined };

/**
 * The rows of `source`'s picker (see the file's head): every one for "people" and "inviteGroup"; for "agents" at most
 * `count` from after `after` (`undefined`: the start), and where the walk stopped. Counted: `things.picker.read`, each
 * person, group or session line read.
 */
export function picked(
	r: ListReads,
	source: PickSource,
	after: PickCursor | undefined,
	count: number,
	counted: () => void,
): Picked {
	const { workspace, caller, purpose, query } = source;
	switch (purpose) {
		case "people":
			return { rows: peopleRows(r, source, counted), next: undefined };
		case "inviteGroup":
			return { rows: inviteGroupRows(r, workspace, caller, wordsOf(query)), next: undefined };
		case "agents":
			return agentRows(r, source, after, count, counted);
	}
}

/** Every person and group `source`'s caller is offered, whose words start with the query's (see `offers`). */
function peopleRows(r: ListReads, { workspace, caller, query }: PickSource, counted: () => void): PickerRow[] {
	const words = wordsOf(query);
	const who = r.rules.who(caller);
	// An owner every person and group; anyone else what the rule offers them, the topmost of their places found once.
	const offering = who.everything ? undefined : r.rules.offering(who);
	const offered = (key: string) => offering === undefined || r.rules.offers(offering, key);
	const rows: PickerRow[] = [];
	for (const { person, name, sort } of r.c.persons.rows()) {
		counted();
		const key = partyKey({ kind: "person", person });
		if (matches(sort, words) && offered(key)) rows.push(personRow(person, name, sort));
	}
	for (const { group, name, sort } of r.c.groups.rows()) {
		counted();
		const key = partyKey({ kind: "group", group });
		if (!matches(sort, words)) continue;
		// A workspace's own groups for a put-in there, also put in nowhere.
		if (managesGroup(r.c, workspace, group) || offered(key)) rows.push(groupRow(group, name, sort));
	}
	return rows;
}

/** A person's picker row (ordered by name: `rank` 0). */
function personRow(person: string, name: string, sort: string): PickerRow {
	const party: Party = { kind: "person", person };
	return { party, key: partyKey(party), label: name, unnamed: false, sort, rank: 0 };
}

/**
 * A page of the session lines' agents `source`'s caller is offered (see the file's head): along each session kind's
 * lines by folded name from the query (its folded text a prefix of the name), or newest first for no query, from
 * after `after`, merged across the kinds in that order, until `count` are found; where it stopped.
 */
function agentRows(
	r: ListReads,
	source: PickSource,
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
		if (kind.of !== "workspace" || catalog.workspaceKind(kind.name)?.agent !== true) continue;
		const lines = byName
			? r.c.workspaces.ordered("byName").rows(kind.name)
			: r.c.workspaces.ordered("byActivity").rows(kind.name);
		const start = after ?? { workspace: "", sort: prefix, touchedAt: Number.POSITIVE_INFINITY };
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
		const party: Party = { kind: "agent", session: line.workspace };
		const key = partyKey(party);
		if (!r.rules.offers(offering, key)) continue;
		const label = labelOf(r, party, who) ?? UNNAMED;
		// The walk went by the session's own name; a reader who may not name it searched nothing it sees.
		if (byName && label.unnamed) continue;
		rows.push({ party, key, ...label, rank: byName ? 0 : -line.touchedAt });
	}
}

const UNNAMED = { label: "", unnamed: true, sort: "" } as const;

/**
 * A session line's place in a walk, as the page gets it: only what its order compares (by name: the folded name a
 * named row shows; newest first: the activity and the id, never the folded name of an agent shown unnamed).
 */
const cursorOf = ({ workspace, sort, touchedAt }: WorkspaceLine, byName: boolean): PickCursor =>
	byName ? { workspace, sort, touchedAt: 0 } : { workspace, sort: "", touchedAt };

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
