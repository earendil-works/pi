// The rows of the things layer's computed lists (target §14), for one caller in one workspace, from the World's access
// rules over its caches: the things linked there or coming down (`ThingsList`), the management listing
// (`ManagedThingsList`), what the caller may link there (`LinkableList`) and the parties present there (`PeopleList`).
// Each is computed whole, in its list's order (`lists.ts`), whenever the World asks its source again (`world.ts`: a
// change at or above the workspace, the caller's person, the kinds, a shown field of one of its things); the source
// diffs it into splices. Nothing here is kept between asks.
//
// The rules a row follows: one visibility rule for every list (hidden rows only for a Hide holder, or for parties a
// Manage people holder; guests see no other members; a thing the caller isn't let in on leaves the server only in the
// management listing, bare), and the hidden-names rule for where a row comes from (a workspace's name only where the
// caller is present) and for an agent's label (its session's name only for a caller present in that session).

import type { Schema } from "@earendil-works/p4/v1";
import type { AccessRules, Who } from "./access-rules.ts";
import type { Caches, ThingLine } from "./caches.ts";
import type { Asker } from "./callers.ts";
import { type Origin, type Party, partyOf } from "./contract.ts";
import { matches } from "./fold.ts";
import {
	type ManagedRow,
	ManagedRowOrder,
	type PartyRow,
	PartyRowOrder,
	type ThingListRow,
	ThingRowOrder,
} from "./lists.ts";
import type { Kinds } from "./lookup.ts";
import {
	type Answer,
	type Counted,
	GONE,
	getsListing,
	NOBODY,
	seesPeople,
	type ThingHere,
	type WorkspaceAccess,
} from "./rules.ts";
import type { RowsSpec } from "./world-rows.ts";

/** What the rows are computed over: the access rules (the World's, with its memos), its caches, the kinds now. */
export type ListReads = { readonly rules: AccessRules; readonly c: Caches; readonly kinds: () => Kinds };

/** Which things a list shows: of a kind or an interface (`""`: any), from here, from above, or both (`""`). */
export type ThingsFilter = { readonly of: string; readonly from: "" | "here" | "above" };

/** The caller in a workspace, as every list of it reads them: their answer on the workspace, whom they count as. */
type Here = {
	readonly workspace: string;
	readonly access: WorkspaceAccess;
	readonly who: Who;
	readonly counted: Counted;
	readonly own: Answer;
	/** The workspaces above it they are present in (`own.above`): where a row's origin is named. */
	readonly named: ReadonlySet<string>;
};

/** `asker` in `workspace`: `undefined` when they aren't present there (no list of it is theirs). */
function hereOf(r: ListReads, workspace: string, asker: Asker): Here | undefined {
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
	const listing = getsListing(here.own.ticks);
	const link = here.own.ticks.includes("link");
	const rows: ManagedRow[] = [];
	forEachThing(r, here, filter, (row, at, hidden, answer) => {
		if (answer === undefined && !listing) return;
		const onlyHere = link && at === workspace && row.linkCount === 1;
		rows.push({ ...thingRow(r, here, row, at, hidden, answer !== undefined), onlyHere });
	});
	return rows;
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
	if (!here.own.ticks.includes("hide")) return;
	const line = r.c.workspaces.get({ workspace: here.workspace })!;
	if (line.parent === "") return;
	const above = r.rules.accessOf(line.parent);
	// A hidden thing's answer is the one it would give here if shown: its grants as they come down to the workspace
	// above, for whom the caller counts as here (a Hide holder present here only still sees what they hide).
	for (const [thing, given] of above.things) {
		if (here.access.things.has(thing) || !shown(given) || !hiddenHere(r, line.workspace, line.showsThings, thing)) {
			continue;
		}
		const row = r.c.things.get({ thing });
		if (row === undefined) continue;
		visit(row, given.at, true, r.rules.thingAnswer(thing, given, depths, here.who, here.counted, kinds));
	}
}

/**
 * Whether a thing from above is hidden in `workspace` (its switch there off, or things not shown there by default and
 * no switch on), not merely dropped there by a nearer thing of a kind that stacks `nearest`.
 */
function hiddenHere(r: ListReads, workspace: string, showsThings: boolean, thing: string): boolean {
	const shown = r.c.switches.get({ workspace, itemKey: `thing/${thing}` })?.shown;
	return shown === undefined ? !showsThings : !shown;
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

/** The party keys a people list shows: persons, groups and named agents (everyone here and the agents are lines). */
const NAMED = /^(person|group|agent)\//;

/**
 * The parties present in `workspace` (`PeopleList`): persons, groups and named agents put in there or coming down,
 * persons hidden there left out; for a Manage people holder there also those present in the workspace above and
 * hidden there (`hidden: true`). A caller who sees no people there (`seesPeople`: a guest) gets their own row only.
 */
export function partyRows(r: ListReads, workspace: string, asker: Asker): PartyRow[] {
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return [];
	const own = here.who.personKey;
	const sees = here.who.everything || seesPeople(here.counted);
	const rows: PartyRow[] = [];
	const add = (key: string, hidden: boolean) => {
		if (!NAMED.test(key) || (!sees && key !== own)) return;
		const row = partyRow(r, here, asker, key, hidden);
		if (row !== undefined) rows.push(row);
	};
	for (const key of here.access.present) if (!here.access.hidden.has(key)) add(key, false);
	if (!sees || !here.own.ticks.includes("managePeople")) return rows;
	const line = r.c.workspaces.get({ workspace })!;
	if (line.parent === "") return rows;
	const above = r.rules.accessOf(line.parent);
	for (const key of above.present) {
		if (above.hidden.has(key)) continue;
		if (!here.access.present.has(key) || here.access.hidden.has(key)) add(key, true);
	}
	return rows;
}

/** Party `key`'s row as seen from the caller's workspace (`undefined`: the party is gone). */
function partyRow(r: ListReads, here: Here, asker: Asker, key: string, hidden: boolean): PartyRow | undefined {
	const party = partyOf(key);
	const label = labelOf(r, party, asker);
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
 * person's or a group's name, a session's agent by the session's name for a caller present in that session, else no
 * label (`""`: the page says "an agent", the hidden-names rule); `undefined` for a party that is gone.
 */
export function labelOf(r: ListReads, party: Party, asker: Asker): Label | undefined {
	switch (party.kind) {
		case "person":
			return labelled(r.c.persons.get({ person: party.person }));
		case "group":
			return labelled(r.c.groups.get({ group: party.group }));
		case "agent": {
			const line = r.c.workspaces.get({ workspace: party.session });
			if (line === undefined || r.rules.answer(party.session, party.session, asker) === undefined) {
				return line === undefined ? undefined : UNNAMED;
			}
			return labelled(line);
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

/** A computed list's source as its object names it: which list, where, for whom, filtered how. */
export type ListSource =
	| ({ readonly list: "things" | "managed"; readonly workspace: string; readonly asker: Asker } & ThingsFilter)
	| {
			readonly list: "linkable";
			readonly workspace: string;
			readonly asker: Asker;
			readonly of: string;
			readonly words: readonly string[];
	  }
	| { readonly list: "people"; readonly workspace: string; readonly asker: Asker };

/** The World's spec of `source`'s rows: where and for whom, its list's order, its rows computed over `r`. */
export function rowsSpecOf(r: ListReads, source: ListSource): RowsSpec<Schema> {
	const { workspace, asker } = source;
	switch (source.list) {
		case "things":
			return { workspace, asker, order: ThingRowOrder, compute: () => thingRows(r, workspace, asker, source) };
		case "managed":
			return { workspace, asker, order: ManagedRowOrder, compute: () => managedRows(r, workspace, asker, source) };
		case "linkable":
			return {
				workspace,
				asker,
				order: ThingRowOrder,
				compute: () => linkableRows(r, workspace, asker, source.of, source.words),
			};
		case "people":
			return { workspace, asker, order: PartyRowOrder, compute: () => partyRows(r, workspace, asker) };
	}
}
