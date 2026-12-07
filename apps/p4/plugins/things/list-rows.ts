// The rows of the things layer's computed lists (target §14), for one caller in one workspace, from the World's access
// rules over its caches: the things linked there or coming down (`ThingsList`), the management listing
// (`ManagedThingsList`), what the caller may link there (`LinkableList`), the parties present there and the owners
// (`PeopleList`); and the groups an invite from there may join (`PickerList`'s `inviteGroup`, read when asked). Each is
// computed whole, in its list's order (`lists.ts`), whenever the World asks its source again (`world.ts`: a change at
// or above the workspace, the caller's person, the kinds); the source diffs it into splices. A change that leaves
// access as it was (a thing's name, view or link count; a party's label) re-rows only its key, through the row function
// the list's last whole computation left (`Computed`: over the caller's access there as it read it, which no such
// change touches). The pickers' whole lists are computed in `picker.ts`.
//
// The rules a row follows: one visibility rule for every list (hidden rows only for a Hide holder, or for parties a
// Manage people holder; guests see no other members, only the owners; a thing the caller isn't let in on leaves the
// server only in the management listing, bare); where a row comes from is the id of a workspace at or above the list's,
// on the caller's own path (its name is theirs to see: target §8, "Inert ancestors"); an agent's name follows the
// hidden-names rule (`labels.ts`). Rows come in no order: the World sorts them by their list's order (`lists.ts`).

import type { GroupId, KindName, PartyKey, PersonId, Schema, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import type { AccessRules, GroupMeeting, Who } from "./access-rules.ts";
import type { Caches, PersonLine, ThingLine } from "./caches.ts";
import type { Asker } from "./callers.ts";
import { itemKey, NO_KIND, type Party, partyKey, partyOf } from "./contract.ts";
import { type Label, labelled, labelOf } from "./labels.ts";
import {
	type ManagedRow,
	ManagedRowOrder,
	type PartyRow,
	PartyRowOrder,
	PickerRowOrder,
	type ThingListRow,
	ThingRowOrder,
} from "./lists.ts";
import type { LocateSource } from "./located.ts";
import type { Kinds } from "./lookup.ts";
import { type PickerSource, pickerList } from "./picker.ts";
import { isGuestsGroupOf } from "./placement.ts";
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
import { NO_PARENT } from "./tables.ts";
import { LineOrder } from "./who-may.ts";
import { type WhoMaySource, whoMayList } from "./who-may-lines.ts";
import type { Computed, RowsSpec } from "./world-rows.ts";

/**
 * What the rows are computed over: the access rules (the World's, with its memos), its caches, the kinds now; and the
 * count of the person and group lines a picker reads (`PICKER_READS`, `world.ts`).
 */
export type ListReads = {
	readonly rules: AccessRules;
	readonly c: Caches;
	readonly kinds: () => Kinds;
	readonly pickerRead: () => void;
};

/** Which things a list shows: of a kind or an interface (`NO_KIND`: any), from here, from above, or both (`""`). */
export type ThingsFilter = { readonly kind: KindName; readonly from: "" | "here" | "above" };

/** The caller in a workspace, as every list of it reads them: their answer on the workspace, whom they count as. */
export type Here = {
	readonly workspace: WorkspaceId;
	readonly access: WorkspaceAccess;
	readonly who: Who;
	readonly counted: Counted;
	readonly own: Answer;
	/** How far above it each of its ancestors is (an answer's `depth`). */
	readonly depths: ReadonlyMap<WorkspaceId, number>;
};

/** `asker` in `workspace`: `undefined` when they aren't present there (no list of it is theirs). */
export function hereOf(r: ListReads, workspace: WorkspaceId, asker: Asker): Here | undefined {
	const access = r.rules.accessOf(workspace);
	if (access === GONE || access.own === undefined) return undefined;
	const who = r.rules.who(asker);
	const counted = who.everything ? NOBODY : r.rules.counted(access, who);
	const own = r.rules.ownAnswer(workspace, access, who, counted);
	if (own === undefined) return undefined;
	return { workspace, access, who, counted, own, depths: r.rules.depths(workspace) };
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
	workspace: WorkspaceId,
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
	// A things list is keyed by thing ids.
	return { rows, rowOf: (key) => rowOf(thingAt(r, here, key as ThingId, filter)) };
}

/**
 * The management listing of `workspace` for `asker` (`ManagedThingsList`): for a Hide, Link or Manage ticks holder
 * there every thing linked or coming down (bare, `letIn: false`, where they aren't let in on it; hidden ones for a
 * Hide holder) with `onlyHere` for a Link holder; for anyone else present `thingsList`'s rows. A thing's row by key
 * over the same `here`.
 */
export function managedList(
	r: ListReads,
	workspace: WorkspaceId,
	asker: Asker,
	filter: ThingsFilter,
): Computed<ManagedRow> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return NOTHING;
	const rows: ManagedRow[] = [];
	forEachThing(r, here, filter, (at) => {
		const listed = managedRow(r, here, at);
		if (listed !== undefined) rows.push(listed);
	});
	return {
		rows,
		rowOf: (key) => {
			// A things list is keyed by thing ids.
			const at = thingAt(r, here, key as ThingId, filter);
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
 * there (target §8). A thing's row by key over the same `here` and Link answers.
 */
export function linkableList(
	r: ListReads,
	workspace: WorkspaceId,
	asker: Asker,
	kind: KindName,
): Computed<ThingListRow> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined || !here.own.ticks.includes("link")) return NOTHING;
	// Link at each workspace things come down from, asked once per workspace.
	const linkAt = new Map<WorkspaceId, boolean>();
	const rows: ThingListRow[] = [];
	for (const thing of here.access.things.keys()) {
		const row = linkableRow(r, here, thing, kind, linkAt);
		if (row !== undefined) rows.push(row);
	}
	// A things list is keyed by thing ids.
	return { rows, rowOf: (key) => linkableRow(r, here, key as ThingId, kind, linkAt) };
}

/**
 * Thing `thing` as the caller (with Link here) may link it (see `linkableRows`); `linkAt` the caller's Link at each
 * workspace above asked so far.
 */
function linkableRow(
	r: ListReads,
	here: Here,
	thing: ThingId,
	kind: KindName,
	linkAt: Map<WorkspaceId, boolean>,
): ThingListRow | undefined {
	const given = here.access.things.get(thing);
	if (given === undefined || given.at === here.workspace || !selects(r.kinds(), given.kind, kind)) return undefined;
	const asker = here.who.asker;
	let link = linkAt.get(given.at);
	if (link === undefined) {
		link = r.rules.answer(given.at, given.at, asker)?.ticks.includes("link") === true;
		linkAt.set(given.at, link);
	}
	if (!link || r.rules.answer(given.at, thing, asker) === undefined) return undefined;
	const row = r.c.things.get({ thing });
	// A fixed thing is linked in its workspace only: never offered to link anywhere else.
	if (row === undefined || row.fixed) return undefined;
	return thingRow(r, here, { row, at: given.at, hidden: false, answer: undefined }, true);
}

/**
 * A thing as the caller's workspace has it: its record, where it is linked, whether it is hidden there (a Hide
 * holder's row of a thing switched off there), and the caller's answer for it there (a hidden one's as if it were
 * shown there).
 */
export type ThingAt = {
	readonly row: ThingLine;
	readonly at: WorkspaceId;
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
export const EVERY_THING: ThingsFilter = { kind: NO_KIND, from: "" };

/**
 * Thing `thing` as the caller's workspace has it (see `ThingAt`), by key, when `filter` shows it: available there, or
 * hidden there for a Hide holder; `undefined` where no list has it.
 */
export function thingAt(r: ListReads, here: Here, thing: ThingId, filter: ThingsFilter): ThingAt | undefined {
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
): { readonly above: WorkspaceAccess; at(thing: ThingId, filter: ThingsFilter): ThingAt | undefined } | undefined {
	if (!here.own.ticks.includes("hide")) return undefined;
	const line = r.c.workspaces.get({ workspace: here.workspace })!;
	if (line.parent === NO_PARENT) return undefined;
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
function shows(r: ListReads, here: Here, filter: ThingsFilter, kind: KindName, at: WorkspaceId): boolean {
	const { from } = filter;
	return selects(r.kinds(), kind, filter.kind) && (from === "" || (from === "here") === (at === here.workspace));
}

/**
 * Whether a thing of `kind` is `wanted`: any (`NO_KIND`), the kind itself, or a kind implementing interface `wanted`
 * now.
 */
function selects(kinds: Kinds, kind: KindName, wanted: KindName): boolean {
	return wanted === NO_KIND || kind === wanted || kinds.interfaceOf(kind) === wanted;
}

/**
 * A thing's row: its record's fields, where it comes from (`null`: linked here) and that workspace's level, its kind's
 * state now.
 */
function thingRow(r: ListReads, here: Here, { row, at, hidden }: ThingAt, letIn: boolean): ThingListRow {
	const kinds = r.kinds();
	return {
		thing: row.thing,
		kind: row.kind,
		implements: kinds.interfaceOf(row.kind),
		name: row.name,
		view: row.view === "" ? null : row.view,
		from: fromOf(here, at),
		// Its depth on the path (`at` is at or above the caller's workspace): their workspace's own less how far above
		// it.
		level: here.depths.size - 1 - here.depths.get(at)!,
		hidden,
		available: kinds.versionOf(row.kind) > 0,
		letIn,
		fixed: row.fixed,
	};
}

/**
 * Where something put or linked at `at` comes from, seen from the caller's workspace: `null` for here, else `at`, a
 * workspace above on the caller's own path (they are present or inert there: its name is theirs to see).
 */
function fromOf(here: Here, at: WorkspaceId): WorkspaceId | null {
	return at === here.workspace ? null : at;
}

/** No party keys: a guest's list reads no member present. */
const NO_KEYS: ReadonlySet<PartyKey> = new Set();

/**
 * The parties present in `workspace` (`PeopleList`): persons, groups and named agents put in there or coming down,
 * persons hidden there left out; for a Manage people holder there also those present in the workspace above and
 * hidden there (`hidden: true`); and every owner, from Pi (present everywhere by the owner route). A caller who sees no
 * people there (`seesPeople`: a guest) gets their own row and the owners', read from those keys alone. A party's row
 * by key over the same `here` and people rule.
 */
export function peopleList(r: ListReads, workspace: WorkspaceId, asker: Asker): Computed<PartyRow> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return NOTHING;
	const people = peopleOf(r, here);
	const rows: PartyRow[] = [];
	const add = (key: PartyKey) => {
		const row = people.rowOf(key);
		if (row !== undefined) rows.push(row);
	};
	const own = here.who.personKey;
	// A guest's own key (they count here through their Guests group, never by a member row: not in `present`); the
	// members present are no rows of theirs, so none is read.
	const present = people.sees ? here.access.present : NO_KEYS;
	if (!people.sees && own !== undefined) add(own);
	for (const key of present) add(key);
	// Those present above and not here (hidden here) come only to a Manage people holder: the rest are added already.
	const above = people.above?.present;
	for (const key of above ?? []) if (!present.has(key)) add(key);
	// The owners no loop above added (a few: index `by_owner`); a guest's own key is no owner's.
	for (const { person } of r.c.persons.index("owners").get(1).values()) {
		const key = partyKey({ kind: "person", person });
		if (!present.has(key) && above?.has(key) !== true) add(key);
	}
	// A people list is keyed by party keys.
	return { rows, rowOf: (key) => people.rowOf(key as PartyKey) };
}

/** The people rule of one caller's workspace (`peopleOf`): whether they see people there, and a party's row there. */
export type PeopleHere = {
	readonly sees: boolean;
	/** The workspace above, for a Manage people holder there who sees people (their hidden rows' source). */
	readonly above: WorkspaceAccess | undefined;
	rowOf(key: PartyKey): PartyRow | undefined;
};

/**
 * The people rule of the caller's workspace (see `peopleList`): whether they see people there, what its workspace
 * above has for a Manage people holder who does (their hidden rows' source), and party `key`'s row there
 * (`undefined`: not shown to the caller): an owner's for every caller (from Pi, never hidden), else present and not
 * hidden, hidden here for that holder, or a guest's own (they count here through their Guests group, never by a member
 * row of their own: their own row still shows). A person's row is read once, for the owner flag and the name.
 */
export function peopleOf(r: ListReads, here: Here): PeopleHere {
	const sees = here.who.everything || seesPeople(here.counted);
	const line = r.c.workspaces.get({ workspace: here.workspace })!;
	const above =
		sees && here.own.ticks.includes("managePeople") && line.parent !== NO_PARENT
			? r.rules.accessOf(line.parent)
			: undefined;
	const own = here.who.personKey;
	// Pi: the farthest of the workspace's ancestors (its depths end at the root).
	let pi = here.workspace;
	for (const at of here.depths.keys()) pi = at;
	// Whether a party that is no owner shows here hidden (`true`), shown (`false`), or not at all (`undefined`).
	const hiddenHere = (key: PartyKey): boolean | undefined => {
		if (!sees && key !== own) return undefined;
		const present = here.access.present.has(key);
		if (present && !here.access.hidden.has(key)) return false;
		if (!sees) return present ? undefined : false;
		return above?.present.has(key) === true && !above.hidden.has(key) ? true : undefined;
	};
	return {
		sees,
		above,
		rowOf: (key) => {
			if (!isNamedParty(key)) return undefined;
			const party = partyOf(key);
			const person = personOf(r.c, party);
			if (isOwner(person))
				return partyRow(here, key, party, labelled(person), { at: pi, hidden: false, owner: true, guests: false });
			const hidden = hiddenHere(key);
			if (hidden === undefined) return undefined;
			const label = party.kind === "person" ? labelled(person) : labelOf(r, party, here.who);
			const at = putIn(r, here.workspace, key);
			return partyRow(here, key, party, label, { at, hidden, owner: false, guests: ownGuests(r, here, party) });
		},
	};
}

/** Party `party`'s person row (`undefined`: not a person, or gone). */
export function personOf(c: Pick<Caches, "persons">, party: Party): PersonLine | undefined {
	return party.kind === "person" ? c.persons.get({ person: party.person }) : undefined;
}

/** Whether `person` has the owner flag: present wherever a workspace exists, by the owner route. */
export function isOwner(person: PersonLine | undefined): boolean {
	return person?.owner === 1;
}

/**
 * Person `person`'s row through a group, for the caller of `people` (target §10, §14: `Locate`'s `through`): when they
 * have no row of their own here (`people.rowOf` answered none) and are not switched off here, through the one of their
 * groups whose row the caller sees here unhidden and whose members the caller may see (`AccessRules.groupAccess`, the
 * judgement `Group`'s admission uses, met here: so a present agent that doesn't manage the group gets none), put in
 * nearest (the lowest depth of its row's `from`), then by key; the person's `from` is that group's. One pass over the
 * person's groups, each group's row read once by the people rule: O(groups × depth) at worst (each row's put-in walk).
 * `undefined`: none, and at once for a caller who sees no people here (no group's row is theirs to see).
 */
export function memberThrough(
	r: ListReads,
	here: Here,
	people: PeopleHere,
	person: PersonId,
): { readonly row: PartyRow; readonly through: GroupId } | undefined {
	const key = partyKey({ kind: "person", person });
	if (!people.sees || here.access.hidden.has(key)) return undefined;
	const met: GroupMeeting = { kind: "met", counts: new Map([[here.workspace, here.counted]]) };
	let best:
		| { readonly group: GroupId; readonly key: PartyKey; readonly depth: number; readonly from: WorkspaceId | null }
		| undefined;
	for (const { partyKey } of r.rules.who({ kind: "person", person }).entries?.groups ?? []) {
		const group = partyOf(partyKey);
		const row = group.kind === "group" ? people.rowOf(partyKey) : undefined;
		if (group.kind !== "group" || row === undefined || row.hidden) continue;
		const depth = row.from === null ? 0 : here.depths.get(row.from)!;
		// Code-point order, as the World orders keys.
		if (best !== undefined && (depth > best.depth || (depth === best.depth && partyKey > best.key))) continue;
		// Met here: the group's row is the caller's to see here, so they see people here (counted here once: `Here`).
		if (r.rules.groupAccess(group.group, here.who, met) === "none") continue;
		best = { group: group.group, key: partyKey, depth, from: row.from };
	}
	if (best === undefined) return undefined;
	// Not an owner: `people.rowOf` answered none for this person (an owner's row is everyone's).
	const party: Party = { kind: "person", person };
	const placed = { at: best.from ?? here.workspace, hidden: false, owner: false, guests: false };
	const row = partyRow(here, key, party, labelOf(r, party, here.who), placed);
	return row === undefined ? undefined : { row, through: best.group };
}

/**
 * Where a party's row says it was put in (`at`: its own member row's workspace; a person through a group, where the
 * group was put in; an owner, Pi), whether it is hidden here, whether it is an owner, whether it is the workspace's own
 * Guests group.
 */
type Placed = {
	readonly at: WorkspaceId;
	readonly hidden: boolean;
	readonly owner: boolean;
	readonly guests: boolean;
};

/**
 * Party `party` (key `key`)'s row as seen from the caller's workspace, labelled `label` (`undefined`: the party is
 * gone, no row) and placed as `placed` says.
 */
function partyRow(
	here: Here,
	key: PartyKey,
	party: Party,
	label: Label | undefined,
	{ at, hidden, owner, guests }: Placed,
): PartyRow | undefined {
	if (label === undefined) return undefined;
	return {
		partyKey: key,
		party,
		name: label.label,
		unnamed: label.unnamed,
		from: fromOf(here, at),
		hidden,
		owner,
		guests,
	};
}

/**
 * Whether `party` is the caller's workspace's own Guests group (its guest links' group; one keyed read): not another
 * workspace's Guests group put in or coming down here.
 */
function ownGuests(r: ListReads, here: Here, party: Party): boolean {
	if (party.kind !== "group") return false;
	const group = r.c.groups.get({ group: party.group });
	return group !== undefined && isGuestsGroupOf(group, here.workspace);
}

/** Where party `key` is put in for `workspace`: the nearest workspace at or above it with its member row. */
function putIn(r: ListReads, workspace: WorkspaceId, key: PartyKey): WorkspaceId {
	for (let at = workspace; at !== NO_PARENT; at = r.c.workspaces.get({ workspace: at })?.parent ?? NO_PARENT) {
		if (r.c.members.get({ workspace: at, partyKey: key }) !== undefined) return at;
	}
	return workspace;
}

/** A keyed value's source as its object names it: where one target sits (`Locate`), or a Who may table's head. */
export type KeyedSource = ({ readonly kind: "locate" } & LocateSource) | ({ readonly kind: "whoMay" } & WhoMaySource);

/** A computed list's source as its object names it: which list, where, for whom, filtered how. */
export type ComputedSource =
	| ({ readonly list: "things" | "managed"; readonly workspace: WorkspaceId; readonly asker: Asker } & ThingsFilter)
	| { readonly list: "linkable"; readonly workspace: WorkspaceId; readonly asker: Asker; readonly kind: KindName }
	| { readonly list: "people"; readonly workspace: WorkspaceId; readonly asker: Asker }
	| ({ readonly list: "picker" } & PickerSource)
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
				keyed: { kind: "things", keyOf: thingKey },
			};
		case "managed":
			return {
				...base,
				order: ManagedRowOrder,
				compute: () => managedList(r, workspace, asker, source),
				keyed: { kind: "things", keyOf: thingKey },
			};
		case "linkable":
			return {
				...base,
				order: ThingRowOrder,
				compute: () => linkableList(r, workspace, asker, source.kind),
				keyed: { kind: "things", keyOf: thingKey },
			};
		case "people":
			return {
				...base,
				order: PartyRowOrder,
				compute: () => peopleList(r, workspace, asker),
				keyed: { kind: "parties", keyOf: partyKeyOf },
			};
		case "picker":
			return {
				...base,
				order: PickerRowOrder,
				compute: () => pickerList(r, source, r.pickerRead),
				keyed: { kind: "parties", keyOf: partyKeyOf },
			};
		case "whoMay":
			return {
				...base,
				order: LineOrder,
				compute: () => whoMayList(r, source),
				keyed: { kind: "parties", keyOf: partyKeyOf },
			};
	}
}

/** A thing row's key. */
const thingKey = (row: { readonly thing: ThingId }): ThingId => row.thing;

/** A party row's or a Who may line's party key. */
const partyKeyOf = (row: { readonly partyKey: PartyKey }): PartyKey => row.partyKey;
