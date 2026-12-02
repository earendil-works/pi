// The rows of the things layer's computed lists (target §14), for one caller in one workspace, from the World's access
// rules over its caches: the things linked there or coming down (`ThingsList`), the management listing
// (`ManagedThingsList`), what the caller may link there (`LinkableList`), the parties present there (`PeopleList`) and
// the groups an invite from there may join (`PickerList`'s `inviteGroup`). Each is computed whole, in its list's order
// (`lists.ts`), whenever the World asks its source again (`world.ts`: a change at or above the workspace, the caller's
// person, the kinds, a shown field of one of its things, a group of a manager at or above it); the source diffs it
// into splices. Nothing here is kept between asks. The people picker's own list is kept by count instead
// (`picker-offers.ts`): its offer spans every workspace the caller is present in.
//
// The rules a row follows: one visibility rule for every list (hidden rows only for a Hide holder, or for parties a
// Manage people holder; guests see no other members; a thing the caller isn't let in on leaves the server only in the
// management listing, bare), and the hidden-names rule for where a row comes from (a workspace's name only where the
// caller is present) and for an agent's label (its session's name only for a caller present in that session).

import type { OrderedMember, Schema, Static } from "@earendil-works/p4/v1";
import type { AccessRules, Who } from "./access-rules.ts";
import type { Caches, ThingLine } from "./caches.ts";
import type { Asker } from "./callers.ts";
import { type ManagedBy, managedByKey, type Origin, type Party, partyKey, partyOf } from "./contract.ts";
import { matches } from "./fold.ts";
import {
	type ChildRow,
	type ManagedRow,
	ManagedRowOrder,
	type PartyRow,
	PartyRowOrder,
	type PickerRow,
	PickerRowOrder,
	type ThingListRow,
	ThingRowOrder,
} from "./lists.ts";
import type { LocateAnswer } from "./locate.ts";
import type { Kinds } from "./lookup.ts";
import type { PickerSource } from "./picker-offers.ts";
import {
	type Answer,
	type Counted,
	GONE,
	getsListing,
	isNamedParty,
	NOBODY,
	seesPeople,
	type ThingHere,
	type WorkspaceAccess,
} from "./rules.ts";
import { LineOrder } from "./who-may.ts";
import { type WhoMaySource, whoMayLines } from "./who-may-lines.ts";
import type { PartyKeys, RowsSpec } from "./world-rows.ts";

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
};

/** `asker` in `workspace`: `undefined` when they aren't present there (no list of it is theirs). */
export function hereOf(r: ListReads, workspace: string, asker: Asker): Here | undefined {
	const access = r.rules.accessOf(workspace);
	if (access === GONE || access.own === undefined) return undefined;
	const who = r.rules.who(asker);
	const counted = who.everything ? NOBODY : r.rules.counted(access, who);
	const own = r.rules.ownAnswer(workspace, access, who, counted);
	if (own === undefined) return undefined;
	return { workspace, access, who, counted, own, named: new Set(own.above) };
}

/**
 * The things linked in `workspace` or coming down to it that `asker` is let in on (`ThingsList`), each with its
 * answer; for a Hide holder there also those hidden there (switched off) they would be let in on if shown.
 */
export function thingRows(r: ListReads, workspace: string, asker: Asker, filter: ThingsFilter): ThingListRow[] {
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return [];
	const rows: ThingListRow[] = [];
	forEachThing(r, here, filter, (row, at, hidden, answer) => {
		if (answer !== undefined) rows.push(thingRow(r, here, row, at, hidden, true));
	});
	return rows;
}

/**
 * The management listing of `workspace` for `asker` (`ManagedThingsList`): for a Hide, Link or Manage ticks holder
 * there every thing linked or coming down (bare, `letIn: false`, where they aren't let in on it; hidden ones for a
 * Hide holder) with `onlyHere` for a Link holder; for anyone else present `thingRows`' rows.
 */
export function managedRows(r: ListReads, workspace: string, asker: Asker, filter: ThingsFilter): ManagedRow[] {
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return [];
	const rows: ManagedRow[] = [];
	forEachThing(r, here, filter, (row, at, hidden, answer) => {
		const listed = managedRow(r, here, row, at, hidden, answer);
		if (listed !== undefined) rows.push(listed);
	});
	return rows;
}

/**
 * A thing's management row for the caller (`row`, linked at `at`, hidden here or not, their answer for it): bare
 * (`letIn: false`) for a Hide, Link or Manage ticks holder they aren't let in on (none for anyone else), with
 * `onlyHere` for a Link holder when it is linked here only.
 */
function managedRow(
	r: ListReads,
	here: Here,
	row: ThingLine,
	at: string,
	hidden: boolean,
	answer: Answer | undefined,
): ManagedRow | undefined {
	if (answer === undefined && !getsListing(here.own.ticks)) return undefined;
	const onlyHere = here.own.ticks.includes("link") && at === here.workspace && row.linkCount === 1;
	return { ...thingRow(r, here, row, at, hidden, answer !== undefined), onlyHere };
}

/**
 * The things `asker` may link into `workspace` (`LinkableList`): with Link here, the things coming down from a
 * workspace above where they have Link and are let in on the thing (not hidden on the way: available here), whose
 * folded name has each of `words` starting a word of it.
 */
export function linkableRows(
	r: ListReads,
	workspace: string,
	asker: Asker,
	of: string,
	words: readonly string[],
): ThingListRow[] {
	const here = hereOf(r, workspace, asker);
	if (here === undefined || !here.own.ticks.includes("link")) return [];
	const kinds = r.kinds();
	// Link at each workspace things come down from, asked once per workspace.
	const linkAt = new Map<string, boolean>();
	const rows: ThingListRow[] = [];
	for (const [thing, given] of here.access.things) {
		if (given.at === workspace || !selects(kinds, given.kind, of)) continue;
		let link = linkAt.get(given.at);
		if (link === undefined) {
			link = r.rules.answer(given.at, given.at, asker)?.ticks.includes("link") === true;
			linkAt.set(given.at, link);
		}
		if (!link || r.rules.answer(given.at, thing, asker) === undefined) continue;
		const row = r.c.things.get({ thing });
		if (row === undefined || !matches(row.name, words)) continue;
		rows.push(thingRow(r, here, row, given.at, false, true));
	}
	return rows;
}

/**
 * Calls `visit` with each thing available in the caller's workspace (`hidden` false) and, for a Hide holder there,
 * each hidden there that the workspace above has (`hidden` true): its record, where it is linked, and the caller's
 * answer for it there (a hidden one's as if it were shown). Filtered by kind or interface and origin.
 */
function forEachThing(
	r: ListReads,
	here: Here,
	{ of, from }: ThingsFilter,
	visit: (row: ThingLine, at: string, hidden: boolean, answer: Answer | undefined) => void,
): void {
	const kinds = r.kinds();
	const shown = (given: ThingHere) =>
		selects(kinds, given.kind, of) && (from === "" || (from === "here") === (given.at === here.workspace));
	const depths = r.rules.depths(here.workspace);
	for (const [thing, given] of here.access.things) {
		if (!shown(given)) continue;
		const row = r.c.things.get({ thing });
		if (row === undefined) continue;
		visit(row, given.at, false, r.rules.thingAnswer(thing, given, depths, here.who, here.counted, kinds));
	}
	const hidden = hiddenOf(r, here);
	if (hidden === undefined) return;
	// A hidden thing's answer is the one it would give here if shown: its grants as they come down to the workspace
	// above, for whom the caller counts as here (a Hide holder present here only still sees what they hide).
	for (const [thing, given] of hidden.above.things) {
		if (!shown(given) || !hidden.has(thing)) continue;
		const row = r.c.things.get({ thing });
		if (row === undefined) continue;
		visit(row, given.at, true, r.rules.thingAnswer(thing, given, depths, here.who, here.counted, kinds));
	}
}

/**
 * For a Hide holder in the caller's workspace (below the root), what the workspace above it has (`above`) and whether
 * a thing of it is hidden here (`has`): not available here, and switched off here or not shown here by default (not
 * merely dropped by a nearer thing of a kind that stacks `nearest`); `undefined` for anyone else.
 */
function hiddenOf(
	r: ListReads,
	here: Here,
): { readonly above: WorkspaceAccess; has(thing: string): boolean } | undefined {
	if (!here.own.ticks.includes("hide")) return undefined;
	const line = r.c.workspaces.get({ workspace: here.workspace })!;
	if (line.parent === "") return undefined;
	return {
		above: r.rules.accessOf(line.parent),
		has: (thing) => {
			if (here.access.things.has(thing)) return false;
			const shown = r.c.switches.get({ workspace: line.workspace, itemKey: `thing/${thing}` })?.shown;
			return shown === undefined ? !line.showsThings : !shown;
		},
	};
}

/** Whether a thing of `kind` is of `of`: any (`""`), the kind itself, or a kind implementing interface `of` now. */
function selects(kinds: Kinds, kind: string, of: string): boolean {
	return of === "" || kind === of || kinds.interfaceOf(kind) === of;
}

/** A thing's row: its record's fields, where it comes from under the hidden-names rule, its kind's state now. */
function thingRow(r: ListReads, here: Here, row: ThingLine, at: string, hidden: boolean, letIn: boolean): ThingListRow {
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
 * hidden there (`hidden: true`). A caller who sees no people there (`seesPeople`: a guest) gets their own row only.
 */
export function partyRows(r: ListReads, workspace: string, asker: Asker): PartyRow[] {
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return [];
	const people = peopleOf(r, here);
	const rows: PartyRow[] = [];
	const add = (key: string) => {
		const row = people.rowOf(key);
		if (row !== undefined) rows.push(row);
	};
	for (const key of here.access.present) add(key);
	// Those present above and not here (hidden here) come only to a Manage people holder: the rest are added already.
	for (const key of people.above?.present ?? []) if (!here.access.present.has(key)) add(key);
	// A guest counts here through their Guests group, never by a member row of their own: their own row still shows.
	const own = here.who.personKey;
	if (!people.sees && own !== undefined && !here.access.present.has(own)) {
		const row = partyRow(r, here, own, false);
		if (row !== undefined) rows.push(row);
	}
	return rows;
}

/**
 * The people rule of the caller's workspace (see `partyRows`): what its workspace above has, for a Manage people holder
 * who sees people (their hidden rows' source), and party `key`'s row there (`undefined`: not shown to the caller).
 */
function peopleOf(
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
	return {
		sees,
		above,
		rowOf: (key) => {
			if (!isNamedParty(key) || (!sees && key !== here.who.personKey)) return undefined;
			if (here.access.present.has(key) && !here.access.hidden.has(key)) return partyRow(r, here, key, false);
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
 * A party's label and its folded form, read by key from the caches (no names are kept: the cached rows hold them): a
 * person's or a group's name, a session's agent by the session's name for a reader (`who`) present in that session
 * (a keyed presence check), else no label (`""`: the page says "an agent", the hidden-names rule); `undefined` for a
 * party that is gone.
 */
export function labelOf(
	r: { readonly rules: AccessRules; readonly c: Caches },
	party: Party,
	who: Who,
): Label | undefined {
	switch (party.kind) {
		case "person":
			return labelled(r.c.persons.get({ person: party.person }));
		case "group":
			return labelled(r.c.groups.get({ group: party.group }));
		case "agent": {
			const line = r.c.workspaces.get({ workspace: party.session });
			if (line === undefined) return undefined;
			return r.rules.presentAt(party.session, who) ? labelled(line) : UNNAMED;
		}
		default:
			return undefined;
	}
}

/** A party's label (see `labelOf`): its text, whether it is unnamed, its folded text. */
export type Label = { readonly label: string; readonly unnamed: boolean; readonly sort: string };

const UNNAMED: Label = { label: "", unnamed: true, sort: "" };

/** A named record's label: its name and its folded name. */
function labelled(row: { readonly name: string; readonly sort: string } | undefined): Label | undefined {
	return row === undefined ? undefined : { label: row.name, unnamed: false, sort: row.sort };
}

/**
 * The groups an invite from `workspace` may join, for `asker` (`PickerList`'s `inviteGroup`; target §10): those
 * managed by `workspace` or a workspace above it whose manager check they pass (Manage people at the managing
 * workspace itself: O(depth)), for an owner also those `people` manage; a share's, a provider's or a plugin's never.
 * Each whose name has every one of `words` starting a word of it.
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

/** A group's picker row. */
export function groupRow(group: string, name: string, sort: string): PickerRow {
	return {
		party: { kind: "group", group },
		key: partyKey({ kind: "group", group }),
		label: name,
		unnamed: false,
		sort,
	};
}

/** A keyed value's source as its object names it: where one target sits (`Locate`), or a Who may table's head. */
export type KeyedSource = ({ readonly of: "locate" } & LocateSource) | ({ readonly of: "whoMay" } & WhoMaySource);

/** Where one target sits, as `Locate` asks: from `workspace`, for `asker`, a thing, a person or a group (`""`: not). */
export type LocateSource = {
	readonly workspace: string;
	readonly asker: Asker;
	readonly thing: string;
	readonly person: string;
	readonly group: string;
	readonly under: string;
};

/**
 * Where `source`'s target sits for its asker (`Locate`, target §14), by key, O(depth): the child rows of the unbroken
 * chain of workspaces they are present in ending at `workspace` (from `under` when it is on that chain), then the
 * thing's management row (placed `here`, `above` or `hidden`), the person's or group's people row (`people`), or the
 * workspace's own child row; one `denied` for every case no list would show (not present, not let in without a
 * management tick, hidden from a non-holder, gone, not under `under`).
 */
export function locatedOf(r: ListReads, source: LocateSource): LocateAnswer {
	const here = hereOf(r, source.workspace, source.asker);
	const path = here === undefined ? undefined : chainOf(r, here, source.under);
	if (here === undefined || path === undefined) return DENIED;
	if (source.thing !== "") {
		const located = locatedThing(r, here, source.thing);
		return located === undefined ? DENIED : { kind: "ready", ...located, path };
	}
	if (source.person !== "" || source.group !== "") {
		const party: Party =
			source.person !== "" ? { kind: "person", person: source.person } : { kind: "group", group: source.group };
		const row = peopleOf(r, here).rowOf(partyKey(party));
		return row === undefined ? DENIED : { kind: "ready", placement: "people", path, row };
	}
	return { kind: "ready", placement: "workspace", path, row: path.at(-1)! };
}

const DENIED: LocateAnswer = { kind: "denied" };

/**
 * The child rows of the workspaces the caller is present in, from the highest of the unbroken chain up from theirs
 * (a presence gap starts it) down to theirs; from `under` when it is on the chain (`""`: none), else `undefined`.
 */
function chainOf(r: ListReads, here: Here, under: string): ChildRow[] | undefined {
	const chain = [here.workspace];
	for (let at = r.c.workspaces.get({ workspace: here.workspace })!.parent; at !== ""; ) {
		if (!r.rules.presentAt(at, here.who)) break;
		chain.push(at);
		at = r.c.workspaces.get({ workspace: at })!.parent;
	}
	const top = under === "" ? chain.length - 1 : chain.indexOf(under);
	if (top === -1) return undefined;
	const rows: ChildRow[] = [];
	for (let i = top; i >= 0; i--) {
		const workspace = chain[i]!;
		const { kind, name, sort } = r.c.workspaces.get({ workspace })!;
		rows.push({ workspace, kind, name, sort, archived: ARCHIVED[r.rules.accessOf(workspace).archived] });
	}
	return rows;
}

/** A workspace's archived mark as a child row has it, by its access's. */
const ARCHIVED = { no: { kind: "no" }, here: { kind: "here" }, above: { kind: "above" } } as const;

/**
 * Thing `thing` as the caller's workspace has it, by key: available there (linked here or from above), or hidden
 * there for a Hide holder; its management row (`managedRow`), `undefined` where the listing shows none.
 */
function locatedThing(
	r: ListReads,
	here: Here,
	thing: string,
): { readonly placement: "here" | "above" | "hidden"; readonly row: ManagedRow } | undefined {
	const row = r.c.things.get({ thing });
	if (row === undefined) return undefined;
	const kinds = r.kinds();
	const depths = r.rules.depths(here.workspace);
	const answer = (given: ThingHere) => r.rules.thingAnswer(thing, given, depths, here.who, here.counted, kinds);
	const given = here.access.things.get(thing);
	if (given !== undefined) {
		const managed = managedRow(r, here, row, given.at, false, answer(given));
		return managed && { placement: given.at === here.workspace ? "here" : "above", row: managed };
	}
	const hidden = hiddenOf(r, here);
	const above = hidden?.above.things.get(thing);
	if (above === undefined || !hidden!.has(thing)) return undefined;
	const managed = managedRow(r, here, row, above.at, true, answer(above));
	return managed && { placement: "hidden", row: managed };
}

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
	| {
			readonly list: "inviteGroups";
			readonly workspace: string;
			readonly asker: Asker;
			readonly words: readonly string[];
	  }
	| { readonly list: "people"; readonly workspace: string; readonly asker: Asker }
	| ({ readonly list: "whoMay" } & WhoMaySource);

/**
 * A list's source as its object names it: a computed list (`ComputedSource`), or a people picker's over its caller's
 * offer (`picker-offers.ts`).
 */
export type ListSource = ComputedSource | PickerSource;

/** The World's spec of `source`'s rows: where and for whom, its list's order, its rows computed over `r`. */
export function rowsSpecOf(r: ListReads, source: ComputedSource): RowsSpec<Schema> {
	const { workspace, asker } = source;
	switch (source.list) {
		case "things":
			return spec(source, ThingRowOrder, () => thingRows(r, workspace, asker, source));
		case "managed":
			return spec(source, ManagedRowOrder, () => managedRows(r, workspace, asker, source));
		case "linkable":
			return spec(source, ThingRowOrder, () => linkableRows(r, workspace, asker, source.of, source.words));
		case "inviteGroups":
			return {
				...spec(source, PickerRowOrder, () => inviteGroupRows(r, workspace, asker, source.words)),
				groups: true,
			};
		case "people":
			return { ...spec(source, PartyRowOrder, () => partyRows(r, workspace, asker)), parties: keyOf };
		case "whoMay":
			return { ...spec(source, LineOrder, () => whoMayLines(r, source)), parties: keyOf };
	}
}

/** A party row's or a Who may line's party key. */
const keyOf: PartyKeys<{ readonly key: string }> = { keyOf: (row) => row.key };

/** A spec of `source`'s rows in `order`, computed by `compute`, reading no group's row, naming no party. */
function spec<S extends Schema>(
	source: ComputedSource,
	order: OrderedMember<S>,
	compute: () => Static<S>[],
): RowsSpec<S> {
	return { workspace: source.workspace, asker: source.asker, order, compute, groups: false, parties: undefined };
}
