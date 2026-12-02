// The rows of the things layer's computed lists (target §14), for one caller in one workspace, from the World's access
// rules over its caches: the things linked there or coming down (`ThingsList`), the management listing
// (`ManagedThingsList`), what the caller may link there (`LinkableList`), the parties present there (`PeopleList`); and
// the groups an invite from there may join (`PickerList`'s `inviteGroup`, read when asked). Each is computed whole, in
// its list's order (`lists.ts`), whenever the World asks its source again (`world.ts`: a change at or above the
// workspace, the caller's person, the kinds); the source diffs it into splices. A change that leaves access as it was
// (a thing's name, view or link count; a party's label) re-rows only its key, through the row function the list's last
// whole computation left (`Computed`: over the caller's access there as it read it, which no such change touches). The
// people picker's rows are no such list: they are read when it is held or searched (`picker.ts`).
//
// The rules a row follows: one visibility rule for every list (hidden rows only for a Hide holder, or for parties a
// Manage people holder; guests see no other members; a thing the caller isn't let in on leaves the server only in the
// management listing, bare), and the hidden-names rule for where a row comes from (a workspace's name only where the
// caller is present) and for an agent's label (`labels.ts`).

import type { Schema } from "@earendil-works/p4/v1";
import { type AccessRules, partyKeysOf, type Who } from "./access-rules.ts";
import type { Caches, ThingLine } from "./caches.ts";
import type { Asker } from "./callers.ts";
import { itemKey, type ManagedBy, managedByKey, type Origin, partyKey, partyOf } from "./contract.ts";
import { matches } from "./fold.ts";
import { labelOf } from "./labels.ts";
import {
	type ChildRow,
	type ManagedRow,
	ManagedRowOrder,
	type PartyRow,
	PartyRowOrder,
	type PickerRow,
	type ThingListRow,
	ThingRowOrder,
} from "./lists.ts";
import type { LocateSource } from "./located.ts";
import type { Kinds } from "./lookup.ts";
import {
	type Answer,
	type Counted,
	GONE,
	getsListing,
	isNamedParty,
	NOBODY,
	seesPeople,
	thingHereOf,
	type WorkspaceAccess,
} from "./rules.ts";
import { LineOrder } from "./who-may.ts";
import { type WhoMaySource, whoMayList } from "./who-may-lines.ts";
import type { Computed, RowsSpec } from "./world-rows.ts";

/** What the rows are computed over: the access rules (the World's, with its memos), its caches, the kinds now. */
export type ListReads = { readonly rules: AccessRules; readonly c: Caches; readonly kinds: () => Kinds };

/** Which things a list shows: of a kind or an interface (`""`: any), from here, from above, or both (`""`). */
export type ThingsFilter = { readonly of: string; readonly from: "" | "here" | "above" };

/** The caller in a workspace, as every list of it reads them: their answer on the workspace, whom they count as. */
export type Here = {
	readonly workspace: string;
	readonly access: WorkspaceAccess;
	readonly who: Who;
	readonly counted: Counted;
	readonly own: Answer;
	/** The workspaces above it they are present in (`own.above`): where a row's origin is named. */
	readonly named: ReadonlySet<string>;
	/** How far above it each of its ancestors is (an answer's `depth`). */
	readonly depths: ReadonlyMap<string, number>;
};

/** `asker` in `workspace`: `undefined` when they aren't present there (no list of it is theirs). */
export function hereOf(r: ListReads, workspace: string, asker: Asker): Here | undefined {
	const access = r.rules.accessOf(workspace);
	if (access === GONE || access.own === undefined) return undefined;
	const who = r.rules.who(asker);
	const counted = who.everything ? NOBODY : r.rules.counted(access, who);
	const own = r.rules.ownAnswer(workspace, access, who, counted);
	if (own === undefined) return undefined;
	return { workspace, access, who, counted, own, named: new Set(own.above), depths: r.rules.depths(workspace) };
}

/** A list nobody's rows are in: its caller isn't present in its workspace. */
const NOTHING: Computed<never> = { rows: [], rowOf: () => undefined };

/**
 * The things linked in `workspace` or coming down to it that `asker` is let in on (`ThingsList`), each with its
 * answer; for a Hide holder there also those hidden there (switched off) they would be let in on if shown. A thing's
 * row by key over the same `here`.
 */
export function thingsList(
	r: ListReads,
	workspace: string,
	asker: Asker,
	filter: ThingsFilter,
): Computed<ThingListRow> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return NOTHING;
	const rowOf = (at: ThingAt | undefined) => (at?.answer === undefined ? undefined : thingRow(r, here, at, true));
	const rows: ThingListRow[] = [];
	forEachThing(r, here, filter, (at) => {
		const row = rowOf(at);
		if (row !== undefined) rows.push(row);
	});
	return { rows, rowOf: (thing) => rowOf(thingAt(r, here, thing, filter)) };
}

/**
 * The management listing of `workspace` for `asker` (`ManagedThingsList`): for a Hide, Link or Manage ticks holder
 * there every thing linked or coming down (bare, `letIn: false`, where they aren't let in on it; hidden ones for a
 * Hide holder) with `onlyHere` for a Link holder; for anyone else present `thingsList`'s rows. A thing's row by key
 * over the same `here`.
 */
export function managedList(r: ListReads, workspace: string, asker: Asker, filter: ThingsFilter): Computed<ManagedRow> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return NOTHING;
	const rows: ManagedRow[] = [];
	forEachThing(r, here, filter, (at) => {
		const listed = managedRow(r, here, at);
		if (listed !== undefined) rows.push(listed);
	});
	return {
		rows,
		rowOf: (thing) => {
			const at = thingAt(r, here, thing, filter);
			return at === undefined ? undefined : managedRow(r, here, at);
		},
	};
}

/**
 * A thing's management row for the caller (`at`: where it is, hidden or not, their answer for it): bare
 * (`letIn: false`) for a Hide, Link or Manage ticks holder they aren't let in on (none for anyone else), with
 * `onlyHere` for a Link holder when it is linked here only.
 */
export function managedRow(r: ListReads, here: Here, at: ThingAt): ManagedRow | undefined {
	if (at.answer === undefined && !getsListing(here.own.ticks)) return undefined;
	const onlyHere = here.own.ticks.includes("link") && at.at === here.workspace && at.row.linkCount === 1;
	return { ...thingRow(r, here, at, at.answer !== undefined), onlyHere };
}

/**
 * The things `asker` may link into `workspace` (`LinkableList`): with Link here, the things coming down from a
 * workspace above where they have Link and are let in on the thing (not hidden on the way: available here), not fixed
 * there (target §8), whose folded name has each of `words` starting a word of it. A thing's row by key over the same
 * `here` and Link answers.
 */
export function linkableList(
	r: ListReads,
	workspace: string,
	asker: Asker,
	of: string,
	words: readonly string[],
): Computed<ThingListRow> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined || !here.own.ticks.includes("link")) return NOTHING;
	// Link at each workspace things come down from, asked once per workspace.
	const linkAt = new Map<string, boolean>();
	const rows: ThingListRow[] = [];
	for (const thing of here.access.things.keys()) {
		const row = linkableRow(r, here, thing, of, words, linkAt);
		if (row !== undefined) rows.push(row);
	}
	return { rows, rowOf: (thing) => linkableRow(r, here, thing, of, words, linkAt) };
}

/**
 * Thing `thing` as the caller (with Link here) may link it (see `linkableRows`); `linkAt` the caller's Link at each
 * workspace above asked so far.
 */
function linkableRow(
	r: ListReads,
	here: Here,
	thing: string,
	of: string,
	words: readonly string[],
	linkAt: Map<string, boolean>,
): ThingListRow | undefined {
	const given = here.access.things.get(thing);
	if (given === undefined || given.at === here.workspace || !selects(r.kinds(), given.kind, of)) return undefined;
	const asker = here.who.asker;
	let link = linkAt.get(given.at);
	if (link === undefined) {
		link = r.rules.answer(given.at, given.at, asker)?.ticks.includes("link") === true;
		linkAt.set(given.at, link);
	}
	if (!link || r.rules.answer(given.at, thing, asker) === undefined) return undefined;
	const row = r.c.things.get({ thing });
	// A fixed thing is linked in its workspace only: never offered to link anywhere else.
	if (row === undefined || row.fixed || !matches(row.sort, words)) return undefined;
	return thingRow(r, here, { row, at: given.at, hidden: false, answer: undefined }, true);
}

/**
 * A thing as the caller's workspace has it: its record, where it is linked, whether it is hidden there (a Hide
 * holder's row of a thing switched off there), and the caller's answer for it there (a hidden one's as if it were
 * shown there).
 */
export type ThingAt = {
	readonly row: ThingLine;
	readonly at: string;
	readonly hidden: boolean;
	readonly answer: Answer | undefined;
};

/**
 * Calls `visit` with each thing available in the caller's workspace and, for a Hide holder there, each hidden there
 * that the workspace above has (see `ThingAt`), those `filter` shows.
 */
function forEachThing(r: ListReads, here: Here, filter: ThingsFilter, visit: (at: ThingAt) => void): void {
	for (const thing of here.access.things.keys()) {
		const at = thingAt(r, here, thing, filter);
		if (at !== undefined) visit(at);
	}
	const hidden = hiddenOf(r, here);
	if (hidden === undefined) return;
	for (const thing of hidden.above.things.keys()) {
		const at = hidden.at(thing, filter);
		if (at !== undefined) visit(at);
	}
}

/** Every thing, from anywhere: `Locate`'s filter. */
export const EVERY_THING: ThingsFilter = { of: "", from: "" };

/**
 * Thing `thing` as the caller's workspace has it (see `ThingAt`), by key, when `filter` shows it: available there, or
 * hidden there for a Hide holder; `undefined` where no list has it.
 */
export function thingAt(r: ListReads, here: Here, thing: string, filter: ThingsFilter): ThingAt | undefined {
	const given = here.access.things.get(thing);
	if (given === undefined) return hiddenOf(r, here)?.at(thing, filter);
	const row = r.c.things.get({ thing });
	if (row === undefined || !shows(r, here, filter, row.kind, given.at)) return undefined;
	const answer = r.rules.thingAnswer(thing, given, here.depths, here.who, here.counted, r.kinds());
	return { row, at: given.at, hidden: false, answer };
}

/**
 * For a Hide holder in the caller's workspace (below the root), what the workspace above it has (`above`) and each
 * thing of it hidden here that `filter` shows (`at`: not available here, and switched off here or not shown here by
 * default, not merely dropped by a nearer thing of a kind that stacks `nearest`); `undefined` for anyone else.
 */
function hiddenOf(
	r: ListReads,
	here: Here,
): { readonly above: WorkspaceAccess; at(thing: string, filter: ThingsFilter): ThingAt | undefined } | undefined {
	if (!here.own.ticks.includes("hide")) return undefined;
	const line = r.c.workspaces.get({ workspace: here.workspace })!;
	if (line.parent === "") return undefined;
	const above = r.rules.accessOf(line.parent);
	return {
		above,
		at: (thing, filter) => {
			const given = above.things.get(thing);
			if (given === undefined || here.access.things.has(thing)) return undefined;
			const item = itemKey({ kind: "thing", thing });
			const shown = r.c.switches.get({ workspace: line.workspace, itemKey: item })?.shown;
			if (shown === undefined ? line.showsThings : shown) return undefined;
			const row = r.c.things.get({ thing });
			if (row === undefined || !shows(r, here, filter, row.kind, given.at)) return undefined;
			// A hidden thing's answer is the one it would give here if shown: its grants as they come down to the
			// workspace above with the rows written here on it applied (what is withheld here), for whom the caller
			// counts as here (a Hide holder present here only still sees what they hide).
			const kinds = r.kinds();
			const asShown = thingHereOf(given, given.kind, here.workspace, r.rules.ticksAt(here.workspace, thing), kinds);
			const answer = r.rules.thingAnswer(thing, asShown, here.depths, here.who, here.counted, kinds);
			return { row, at: given.at, hidden: true, answer };
		},
	};
}

/** Whether a list filtered by `filter` shows a thing of `kind` linked at `at` (its kind or interface, from where). */
function shows(r: ListReads, here: Here, { of, from }: ThingsFilter, kind: string, at: string): boolean {
	return selects(r.kinds(), kind, of) && (from === "" || (from === "here") === (at === here.workspace));
}

/** Whether a thing of `kind` is of `of`: any (`""`), the kind itself, or a kind implementing interface `of` now. */
function selects(kinds: Kinds, kind: string, of: string): boolean {
	return of === "" || kind === of || kinds.interfaceOf(kind) === of;
}

/** A thing's row: its record's fields, where it comes from under the hidden-names rule, its kind's state now. */
function thingRow(r: ListReads, here: Here, { row, at, hidden }: ThingAt, letIn: boolean): ThingListRow {
	const kinds = r.kinds();
	return {
		thing: row.thing,
		kind: row.kind,
		implements: kinds.interfaceOf(row.kind),
		name: row.name,
		sort: row.sort,
		view: row.view === "" ? null : row.view,
		from: originOf(r, here, at),
		hidden,
		available: kinds.versionOf(row.kind) > 0,
		letIn,
		fixed: row.fixed,
	};
}

/** Where something put or linked at `at` comes from, seen from the caller's workspace (the hidden-names rule). */
function originOf(r: ListReads, here: Here, at: string): Origin {
	if (at === here.workspace) return HERE;
	if (!here.who.everything && !here.named.has(at)) return ABOVE_UNNAMED;
	return { kind: "above", workspace: at, name: r.c.workspaces.get({ workspace: at })?.name ?? "" };
}

const HERE: Origin = { kind: "here" };
const ABOVE_UNNAMED: Origin = { kind: "aboveUnnamed" };

/**
 * The parties present in `workspace` (`PeopleList`): persons, groups and named agents put in there or coming down,
 * persons hidden there left out; for a Manage people holder there also those present in the workspace above and
 * hidden there (`hidden: true`). A caller who sees no people there (`seesPeople`: a guest) gets their own row only. A
 * party's row by key over the same `here` and people rule.
 */
export function peopleList(r: ListReads, workspace: string, asker: Asker): Computed<PartyRow> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return NOTHING;
	const people = peopleOf(r, here);
	const rows: PartyRow[] = [];
	const add = (key: string) => {
		const row = people.rowOf(key);
		if (row !== undefined) rows.push(row);
	};
	for (const key of here.access.present) add(key);
	// Those present above and not here (hidden here) come only to a Manage people holder: the rest are added already.
	for (const key of people.above?.present ?? []) if (!here.access.present.has(key)) add(key);
	const own = here.who.personKey;
	if (!people.sees && own !== undefined && !here.access.present.has(own)) add(own);
	return { rows, rowOf: people.rowOf };
}

/**
 * The people rule of the caller's workspace (see `peopleList`): whether they see people there, what its workspace
 * above has for a Manage people holder who does (their hidden rows' source), and party `key`'s row there
 * (`undefined`: not shown to the caller): present and not hidden, hidden here for that holder, or a guest's own (they
 * count here through their Guests group, never by a member row of their own: their own row still shows).
 */
export function peopleOf(
	r: ListReads,
	here: Here,
): {
	readonly sees: boolean;
	readonly above: WorkspaceAccess | undefined;
	rowOf(key: string): PartyRow | undefined;
} {
	const sees = here.who.everything || seesPeople(here.counted);
	const line = r.c.workspaces.get({ workspace: here.workspace })!;
	const above =
		sees && here.own.ticks.includes("managePeople") && line.parent !== "" ? r.rules.accessOf(line.parent) : undefined;
	const own = here.who.personKey;
	return {
		sees,
		above,
		rowOf: (key) => {
			if (!isNamedParty(key) || (!sees && key !== own)) return undefined;
			const present = here.access.present.has(key);
			if (present && !here.access.hidden.has(key)) return partyRow(r, here, key, false);
			if (!sees) return present ? undefined : partyRow(r, here, key, false);
			const hidden = above?.present.has(key) === true && !above.hidden.has(key);
			return hidden ? partyRow(r, here, key, true) : undefined;
		},
	};
}

/** Party `key`'s row as seen from the caller's workspace (`undefined`: the party is gone). */
function partyRow(r: ListReads, here: Here, key: string, hidden: boolean): PartyRow | undefined {
	const party = partyOf(key);
	const label = labelOf(r, party, here.who);
	if (label === undefined) return undefined;
	return {
		party,
		key,
		label: label.label,
		unnamed: label.unnamed,
		sort: label.sort,
		from: originOf(r, here, putIn(r, here.workspace, key)),
		hidden,
	};
}

/** Where party `key` is put in for `workspace`: the nearest workspace at or above it with its member row. */
function putIn(r: ListReads, workspace: string, key: string): string {
	for (let at = workspace; at !== ""; at = r.c.workspaces.get({ workspace: at })?.parent ?? "") {
		if (r.c.members.get({ workspace: at, partyKey: key }) !== undefined) return at;
	}
	return workspace;
}

/**
 * The groups an invite from `workspace` may join, for `asker` (`PickerList`'s `inviteGroup`; target §10): those
 * managed by `workspace` or a workspace above it whose manager check they pass (Manage people at the managing
 * workspace itself, a keyed check at each: O(depth)), for an owner also those `people` manage; a share's, a
 * provider's or a plugin's never. Each whose name has every one of `words` starting a word of it.
 */
export function inviteGroupRows(r: ListReads, workspace: string, asker: Asker, words: readonly string[]): PickerRow[] {
	const who = r.rules.who(asker);
	const managers: string[] = [];
	for (let at = workspace; at !== ""; at = r.c.workspaces.get({ workspace: at })?.parent ?? "") {
		const by: ManagedBy = { kind: "workspace", workspace: at };
		if (r.rules.manages(by, who, new Set())) managers.push(managedByKey(by));
	}
	if (who.entries?.owner === true) managers.push(managedByKey({ kind: "people" }));
	const rows: PickerRow[] = [];
	for (const key of managers) {
		for (const { group, name, sort } of r.c.groups.index("ofManager").get(key).values()) {
			if (matches(sort, words)) rows.push(groupRow(group, name, sort));
		}
	}
	return rows;
}

/** A group's picker row (ordered by name: `rank` 0). */
export function groupRow(group: string, name: string, sort: string): PickerRow {
	return {
		party: { kind: "group", group },
		key: partyKey({ kind: "group", group }),
		label: name,
		unnamed: false,
		sort,
		rank: 0,
	};
}

/** A keyed value's source as its object names it: where one target sits (`Locate`), or a Who may table's head. */
export type KeyedSource = ({ readonly of: "locate" } & LocateSource) | ({ readonly of: "whoMay" } & WhoMaySource);

/** A computed list's source as its object names it: which list, where, for whom, filtered how. */
export type ComputedSource =
	| ({ readonly list: "things" | "managed"; readonly workspace: string; readonly asker: Asker } & ThingsFilter)
	| {
			readonly list: "linkable";
			readonly workspace: string;
			readonly asker: Asker;
			readonly of: string;
			readonly words: readonly string[];
	  }
	| { readonly list: "people"; readonly workspace: string; readonly asker: Asker }
	| ({ readonly list: "whoMay" } & WhoMaySource);

/**
 * The World's spec of `source`'s rows: where and for whom, its list's order, its rows computed over `r`, whole and by
 * key (a thing's for the things lists, a party's for the people list and Who may).
 */
export function rowsSpecOf(r: ListReads, source: ComputedSource): RowsSpec<Schema> {
	const { workspace, asker } = source;
	const base = { workspace, asker };
	switch (source.list) {
		case "things":
			return {
				...base,
				order: ThingRowOrder,
				compute: () => thingsList(r, workspace, asker, source),
				keyed: { of: "things", keyOf: thingKey },
			};
		case "managed":
			return {
				...base,
				order: ManagedRowOrder,
				compute: () => managedList(r, workspace, asker, source),
				keyed: { of: "things", keyOf: thingKey },
			};
		case "linkable":
			return {
				...base,
				order: ThingRowOrder,
				compute: () => linkableList(r, workspace, asker, source.of, source.words),
				keyed: { of: "things", keyOf: thingKey },
			};
		case "people":
			return {
				...base,
				order: PartyRowOrder,
				compute: () => peopleList(r, workspace, asker),
				keyed: { of: "parties", keyOf: partyKeyOf },
			};
		case "whoMay":
			return {
				...base,
				order: LineOrder,
				compute: () => whoMayList(r, source),
				keyed: { of: "parties", keyOf: partyKeyOf },
			};
	}
}

/** A thing row's key. */
const thingKey = (row: { readonly thing: string }): string => row.thing;

/** A party row's or a Who may line's party key. */
const partyKeyOf = (row: { readonly key: string }): string => row.key;

/**
 * The roots list's rows of `person` (`RootsList`, target §14): an owner's Pi; anyone else's the workspaces where
 * their parties are put in, that they are present in and aren't present at its parent (keyed reads of their member
 * rows, `presentAt` at each place and its parent: O(their parties' member rows)).
 */
export function rootRows({ rules, c }: ListReads, person: string): ChildRow[] {
	const who = rules.who({ kind: "person", person });
	if (who.everything) {
		// Pi: the one line without a parent.
		const pi = c.workspaces.index("children").get("").values().next().value;
		return pi === undefined ? [] : [childRowOf(pi)];
	}
	const roots = new Map<string, ChildRow>();
	for (const party of partyKeysOf(who)) {
		for (const { workspace } of c.members.index("byParty").get(party).values()) {
			if (roots.has(workspace) || !rules.presentAt(workspace, who)) continue;
			const line = c.workspaces.get({ workspace })!;
			if (line.parent === "" || !rules.presentAt(line.parent, who)) roots.set(workspace, childRowOf(line));
		}
	}
	return [...roots.values()];
}

/** A workspace's line as a list row shows it (`ChildRow`). */
export function childRowOf({ workspace, kind, name, sort }: ChildLine): ChildRow {
	return { workspace, kind, name, sort };
}

/** The fields of a workspace's line a list row shows. */
type ChildLine = { readonly workspace: string; readonly kind: string; readonly name: string; readonly sort: string };
