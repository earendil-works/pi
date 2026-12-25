// The rows of the things layer's computed lists (target §14), for one caller in one workspace, from the World's access
// rules over its caches: the things living there or coming down (`ThingsList`), the parties with a role there and on a
// thing there (`ShareList`, the people list and Share's), the workspace's open invite links (`InviteLinks`, for its
// Admins); and the pickers (`PickerList`, `AgentsPicker`'s view, `picker.ts`). Each is computed whole, in its list's
// order (`lists.ts`), whenever the World asks its source again (`world.ts`: a change at or above the workspace, a role
// row of the caller's parties there, the caller's person, the kinds); the source diffs it into splices. A change that
// leaves access as it was (a thing's name or view; a party's label) re-rows only its key, through the row function the
// list's last whole computation left (`Computed`).
//
// The rules a row follows: one visibility rule for every list: a caller lists only what they can open (target §14:
// a thing they are let in on; hidden rows only for a Hide holder there, as they would be let in on them shown); a
// session's agents see lists by their role exactly as persons do; a thing's row carries the caller's ticks from the
// answer that lets them in on it (no second evaluation, no copy; none on a bare row); where a row comes from is the id
// of a workspace at or above the list's, on the caller's own path (its name is theirs to see: target §8, "Inert
// ancestors"); an agent's name follows the hidden-names rule (`labels.ts`). Rows come in no order: the World sorts
// them by their list's order.

import type {
	GroupId,
	KindName,
	ManagedByKey,
	PartyKey,
	PersonId,
	Schema,
	ThingId,
	ThingOrWorkspaceId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type AccessRules, type GroupMeeting, shortOf, type Who } from "./access-rules.ts";
import { type AllGroupsSource, allGroups } from "./all-groups.ts";
import { type AllPeopleSource, allPeople, type PersonRolesSource, personRoles } from "./all-people.ts";
import type { Caches, ElevationLine, GroupLine, PersonLine, RoleLine, ThingLine } from "./caches.ts";
import { asWorkspace, type Caller, NO_KIND, type Party, partyKey, partyOf, type Source } from "./contract.ts";
import {
	type AllLinksSource,
	allInviteLinks,
	type InviteLinksSource,
	inviteLinks,
	type LinkPeopleSource,
	linkPeople,
} from "./invite-links.ts";
import { keptFromColumns } from "./kept.ts";
import { labelled, labelOf } from "./labels.ts";
import {
	AgentElevationOrder,
	AgentPickRowOrder,
	AgentsThingOrder,
	LinkPersonOrder,
	LinkRowOrder,
	type ManagedRow,
	ManagedRowOrder,
	PersonRoleRowOrder,
	PickerRowOrder,
	PiGroupRowOrder,
	PiLinkRowOrder,
	PiPersonRowOrder,
	PrivateLeavingOrder,
	type ShareBy,
	type ShareRow,
	ShareRowOrder,
	type ShareSetter,
	type ThingListRow,
	ThingRowOrder,
} from "./lists.ts";
import type { LocateSource, PlaceSource, PlacesSource } from "./located.ts";
import type { Kinds } from "./lookup.ts";
import { type AgentsSource, agentsList, type PickerSource, pickerList } from "./picker.ts";
import {
	type InheritedSource,
	type InviteAgentsSource,
	inviteAgents,
	type PrivatePreviewSource,
	privateLeaving,
} from "./previews.ts";
import type { Answer, ThingHere, WorkspaceAccess } from "./rules.ts";
import { admin, type Role } from "./rungs.ts";
import { type SessionElevationsSource, sessionElevations } from "./session-elevations.ts";
import { NO_PARENT, NOT_KEPT } from "./tables.ts";
import type { Computed, RowKey, RowsSpec } from "./world-rows.ts";

/**
 * What the rows are computed over: the access rules (the World's, with its memos), its caches, the kinds now; the count
 * of the person and group lines a picker reads (`PICKER_READS`, `world.ts`) and of an archive list's seeks; and the
 * World's clock (an invite link's expiry).
 */
export type ListReads = {
	readonly rules: AccessRules;
	readonly c: Caches;
	readonly kinds: () => Kinds;
	readonly pickerRead: () => void;
	/** Whether a roster group can be offered for new access. */
	readonly verifiedGroupSource: (key: ManagedByKey) => boolean;
	/** Counts one seek of an archive list's read (`archived-lists.ts`). */
	readonly archivedSeek: () => void;
	readonly now: () => number;
	/** The machine's owner (`WorldSources.machineOwner`). */
	readonly machineOwner: () => PersonId;
	/** Pi's id (an owner's share row is their row there). */
	readonly pi: () => WorkspaceId;
};

/** Which things a list shows: of a kind or an interface (`NO_KIND`: any), from here, from above, or both (`""`). */
export type ThingsFilter = { readonly kind: KindName; readonly from: "" | "here" | "above" };

/** The caller in a workspace, as every list of it reads them: who they are, their role and answer on the workspace. */
export type Here = {
	readonly workspace: WorkspaceId;
	readonly access: WorkspaceAccess;
	readonly who: Who;
	readonly own: Answer;
	/** Their role there, read once for the list: each row whose kind asks a rung is measured by it (`placesHere`). */
	readonly role: Role;
	/** How far above it each of its ancestors is (an answer's `depth`). */
	readonly depths: ReadonlyMap<WorkspaceId, number>;
};

/** `caller` in `workspace`: `undefined` when they aren't present there (no list of it is theirs). */
export function hereOf(r: ListReads, workspace: WorkspaceId, caller: Caller): Here | undefined {
	return hereAs(r, workspace, r.rules.who(caller));
}

/** `hereOf` for a caller read already as `who`. */
export function hereAs(r: ListReads, workspace: WorkspaceId, who: Who): Here | undefined {
	const access = r.rules.accessOf(workspace);
	const own = r.rules.ownAnswer(workspace, access.own, who);
	if (own === undefined) return undefined;
	const { role } = r.rules.roleAt(who, workspace);
	return { workspace, access, who, own, role, depths: r.rules.depths(workspace) };
}

/** A list nobody's rows are in: its caller isn't present in its workspace. */
const NOTHING: Computed<never> = { rows: [], rowOf: () => undefined };

/**
 * The things living in `workspace` or coming down to it that `caller` is let in on (`ThingsList`); for a Hide holder
 * there also those hidden there that they would be let in on shown. A thing's row by key over the same `here`.
 */
export function thingsList(
	r: ListReads,
	workspace: WorkspaceId,
	caller: Caller,
	filter: ThingsFilter,
): Computed<ThingListRow> {
	const here = hereOf(r, workspace, caller);
	if (here === undefined) return NOTHING;
	const rowOf = (at: ThingAt | undefined) => (at === undefined ? undefined : letInRow(r, here, at));
	const rows: ThingListRow[] = [];
	for (const thing of here.access.things.keys()) {
		const row = rowOf(thingAt(r, here, thing, filter));
		if (row !== undefined) rows.push(row);
	}
	const hidden = hiddenOf(r, here);
	for (const thing of hidden?.above.things.keys() ?? []) {
		const row = rowOf(hidden!.at(thing, filter));
		if (row !== undefined) rows.push(row);
	}
	// A things list is keyed by thing ids.
	return { rows, rowOf: (key) => rowOf(thingAt(r, here, key as ThingId, filter)) };
}

/**
 * A thing as the caller's workspace has it: its record, where it lives, whether it is hidden there (a Hide holder's
 * row of a thing switched off there), and the caller's answer for it there (a hidden one's as if it were shown).
 */
export type ThingAt = {
	readonly row: ThingLine;
	readonly at: WorkspaceId;
	readonly hidden: boolean;
	readonly answer: Answer;
};

/** Every thing, from anywhere: `Locate`'s filter. */
export const EVERY_THING: ThingsFilter = { kind: NO_KIND, from: "" };

/**
 * Thing `thing` as the caller's workspace has it (see `ThingAt`), by key, when `filter` shows it and the caller is let
 * in on it: available there, or hidden there for a Hide holder; `undefined` where no list of theirs has it.
 */
export function thingAt(r: ListReads, here: Here, thing: ThingId, filter: ThingsFilter): ThingAt | undefined {
	const given = here.access.things.get(thing);
	if (given === undefined) return hiddenOf(r, here)?.at(thing, filter);
	const row = r.c.things.get({ thing });
	if (row === undefined || !shows(r, here, filter, row.kind, given.at)) return undefined;
	// Listing only: a thing of a kind no plugin registers stays listed, unavailable (target §7).
	const answer = r.rules.listedThingAnswer(here.workspace, thing, given, here.depths, here.who);
	return answer === undefined ? undefined : { row, at: given.at, hidden: false, answer };
}

/**
 * For a Hide holder in the caller's workspace (below the root), what the workspace above it has (`above`) and each
 * thing of it hidden here that `filter` shows and the caller would be let in on shown (`at`: not available here,
 * switched off here or not shown here by default); `undefined` for anyone else.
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
			// From above and not available here: hidden here (by its switch, or a quiet place).
			const given = above.things.get(thing);
			if (given === undefined || here.access.things.has(thing)) return undefined;
			const row = r.c.things.get({ thing });
			if (row === undefined || !shows(r, here, filter, row.kind, given.at)) return undefined;
			// Its answer as it would be here shown: the caller's role on it seen from here.
			const answer = r.rules.listedThingAnswer(here.workspace, thing, given, here.depths, here.who);
			return answer === undefined ? undefined : { row, at: given.at, hidden: true, answer };
		},
	};
}

/** Whether a list filtered by `filter` shows a thing of `kind` living at `at` (its kind or interface, from where). */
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
 * A thing's row: its record's fields, where it comes from (`null`: here) and that workspace's level, its kind's now,
 * whether the reader may share it there (`shares`, `sharesHere`), and `ticks`, the caller's from its answer there
 * (taken as they are, not copied).
 */
export function thingRow(
	r: ListReads,
	here: Pick<Here, "workspace" | "depths">,
	{ row, at, hidden }: Pick<ThingAt, "row" | "at" | "hidden">,
	shares: boolean,
	ticks: string[],
	places: boolean,
): ThingListRow {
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
		letIn: true,
		fixed: row.fixed,
		kept: keptFromColumns(row),
		// Listed while blocked only as a manager's bare row, or a kind no plugin registers (unavailable).
		blocked: r.rules.blocked(row) ?? null,
		shares,
		ticks,
		places,
	};
}

/** A bare row's ticks (the caller isn't let in on its thing): none, one array every such row shares. */
const NO_TICKS: string[] = [];

/**
 * The management listing of `workspace` for `caller` (`ManagedThingsList`, target §14): the things list's rows, and a
 * bare row (`letIn: false`) for each thing living or coming down there (or hidden there, for a Hide holder) that they
 * aren't let in on but have an action on there (`managedAction`); none for anything else. A thing's row by key over the
 * same `here`.
 */
export function managedList(
	r: ListReads,
	workspace: WorkspaceId,
	caller: Caller,
	filter: ThingsFilter,
): Computed<ManagedRow> {
	const here = hereOf(r, workspace, caller);
	if (here === undefined) return NOTHING;
	const rowOf = (thing: ThingId) => managedRow(r, here, thing, filter);
	const rows: ManagedRow[] = [];
	for (const thing of here.access.things.keys()) {
		const row = rowOf(thing);
		if (row !== undefined) rows.push(row);
	}
	// What the workspace above has and this one doesn't (hidden here), for a Hide holder.
	for (const thing of hiddenOf(r, here)?.above.things.keys() ?? []) {
		if (here.access.things.has(thing)) continue;
		const row = rowOf(thing);
		if (row !== undefined) rows.push(row);
	}
	// A things list is keyed by thing ids.
	return { rows, rowOf: (key) => rowOf(key as ThingId) };
}

/** The row of a thing the caller of `here` is let in on there, `at`: its answer's ticks, its `shares` and `places`. */
function letInRow(r: ListReads, here: Here, at: ThingAt): ThingListRow {
	const { thing, kind } = at.row;
	return thingRow(r, here, at, sharesHere(r, here, thing), at.answer.ticks, placesHere(r, here, kind));
}

/** Thing `thing`'s management row for the caller of `here` (see `managedList`), or none. */
export function managedRow(r: ListReads, here: Here, thing: ThingId, filter: ThingsFilter): ManagedRow | undefined {
	const at = thingAt(r, here, thing, filter);
	if (at !== undefined) return letInRow(r, here, at);
	const bare = bareAt(r, here, thing, filter);
	return bare === undefined
		? undefined
		: { ...thingRow(r, here, bare, sharesHere(r, here, thing), NO_TICKS, bare.places), letIn: false };
}

/**
 * Thing `thing` as the caller of `here` may manage it without being let in on it (target §14): available there or
 * hidden there (a Hide holder's), shown by `filter`, of a kind with ticks at all, and with an action on it there: Move
 * (it lives here, not fixed, not kept: Delete; moving it needs Share's check too, never on a bare row) or Hide (from
 * above: hiding a shown one or showing a hidden one), each only where the caller reaches its kind's `placeAtLeast`
 * there (`places`, handed on to the row), or Share (as its write accepts it, `sharesThing`).
 */
function bareAt(
	r: ListReads,
	here: Here,
	thing: ThingId,
	filter: ThingsFilter,
): (Pick<ThingAt, "row" | "at" | "hidden"> & { readonly places: boolean }) | undefined {
	const shown = here.access.things.get(thing);
	const line = r.c.workspaces.get({ workspace: here.workspace })!;
	const given = shown ?? (line.parent === NO_PARENT ? undefined : r.rules.accessOf(line.parent).things.get(thing));
	if (given === undefined) return undefined;
	const hidden = shown === undefined;
	if (hidden && !here.own.ticks.includes("hide")) return undefined;
	const row = r.c.things.get({ thing });
	if (row === undefined || !shows(r, here, filter, row.kind, given.at)) return undefined;
	const table = r.kinds().tableOf(row.kind);
	if (table.rungs.people.admin.size === 0 && table.rungs.agents.admin.size === 0) return undefined;
	const ticks = here.own.ticks;
	const places = placesHere(r, here, row.kind);
	const move =
		places && given.at === here.workspace && !row.fixed && row.keptBy === NOT_KEPT && ticks.includes("move");
	const hide = places && given.at !== here.workspace && ticks.includes("hide");
	const share = !move && !hide && !hidden && sharesThing(r, here, thing, given);
	return move || hide || share ? { row, at: given.at, hidden, places } : undefined;
}

/**
 * Whether the caller of `here` reaches what kind `kind` asks at its workspace to hide or show, move or remove one of
 * its things there (a row's `places`: `placeShortfall`'s rule, the commit's, by the role `here` holds).
 */
function placesHere(r: ListReads, here: Pick<Here, "who" | "role">, kind: KindName): boolean {
	const needed = r.rules.placeAtLeast(kind)?.[here.who.audience];
	return needed === undefined || shortOf(needed, here.role) === undefined;
}

/**
 * Whether the caller of `here` may share thing `thing` there (a row's `shares`): available there (not hidden) and
 * `sharesThing`. No walk for a caller without Share there.
 */
function sharesHere(r: ListReads, here: Here, thing: ThingId): boolean {
	const given = here.access.things.get(thing);
	return given !== undefined && sharesThing(r, here, thing, given);
}

/**
 * Whether the caller of `here` may share thing `thing`, available there as `given`, as `Workspace.share` accepts it
 * (`shareCheck`): Share in the workspace, and Admin on the thing as seen from there.
 */
function sharesThing(r: ListReads, here: Here, thing: ThingId, given: ThingHere): boolean {
	return here.own.ticks.includes("share") && r.rules.roleOn(here.who, here.workspace, thing, given).role === "admin";
}

/**
 * Where something at `at` comes from, seen from the caller's workspace: `null` for here, else `at`, a workspace above
 * on the caller's own path (they are present or inert there: its name is theirs to see).
 */
function fromOf(here: Pick<Here, "workspace">, at: WorkspaceId): WorkspaceId | null {
	return at === here.workspace ? null : at;
}

/**
 * The parties with a role at `workspace`, and on `thing` there when one is asked (`ShareList`, target §11, §14): one
 * row per party with a row on the path from Pi to `workspace` (or on the thing) that is present there (a rung, by
 * `roleAt`; on a thing by rule (c)), for anyone present there; the owners among them through their locked Admin row at
 * Pi. A party's row by key over the same `here`.
 */
export function shareList(
	r: ListReads,
	workspace: WorkspaceId,
	caller: Caller,
	thing: ThingId | "",
): Computed<ShareRow> {
	const here = hereOf(r, workspace, caller);
	if (here === undefined) return NOTHING;
	const on = thing === "" ? undefined : onThing(r, here, thing);
	if (thing !== "" && on === undefined) return NOTHING;
	// The parties with a row on the path (or on the thing): a role row changing asks the list whole, so a patch (a label,
	// a person's groups) re-rows only these.
	const keys = new Set<PartyKey>();
	for (const at of here.depths.keys()) {
		for (const row of r.c.roles.index("here").get(at).values()) keys.add(row.partyKey);
		// An elevated party with no role row on the path is Admin by its elevation (target §11).
		for (const row of r.c.elevations.index("here").get(at).values()) keys.add(row.partyKey);
	}
	if (on !== undefined) for (const row of r.c.roles.index("here").get(on.thing).values()) keys.add(row.partyKey);
	// Who set each row's deciding row, kept with the row computed last (what its setter's label patches): only for the
	// rows there are, so it is bounded by the list, not by the parties a patch asks about.
	const named = new Map<RowKey, readonly PartyKey[]>();
	const rowOf = (key: PartyKey) => {
		const entry = keys.has(key) ? shareEntry(r, here, key, on) : undefined;
		if (entry === undefined) named.delete(key);
		else named.set(key, entry.named);
		return entry?.row;
	};
	const rows: ShareRow[] = [];
	for (const key of keys) {
		const row = rowOf(key);
		if (row !== undefined) rows.push(row);
	}
	// A share list is keyed by party keys.
	return { rows, rowOf: (key) => rowOf(key as PartyKey), namedOf: (key) => named.get(key) ?? [] };
}

/**
 * Thing `thing` as available in the caller's workspace, when they are let in on it there or may share it (a thing of
 * a kind whose ticks are its agents' only has people only through its Share holders, `sharesThing`); else none.
 */
export function onThing(
	r: ListReads,
	here: Here,
	thing: ThingId,
): { readonly thing: ThingId; readonly given: ThingHere } | undefined {
	const given = here.access.things.get(thing);
	if (given === undefined) return undefined;
	const letIn = r.rules.thingAnswer(here.workspace, thing, given, here.depths, here.who) !== undefined;
	return letIn || sharesThing(r, here, thing, given) ? { thing, given } : undefined;
}

/**
 * Party `key`'s row of a share list (see `shareList`): its role (`undefined`: none there, no row), the row that decides
 * it (`from`, and who set it: `by`), its name under the hidden-names rule, and whether it is an owner.
 */
export function shareRow(
	r: ListReads,
	here: Here,
	key: PartyKey,
	on: { readonly thing: ThingId; readonly given: ThingHere } | undefined,
): ShareRow | undefined {
	return shareEntry(r, here, key, on)?.row;
}

/** A share row's `extrasHere` without a row of the party's own on the target: one array every such row shares. */
const NO_EXTRAS: string[] = [];

/**
 * Party `key`'s share row (`shareRow`) and the parties it names besides its own: who set its deciding row (a person or a
 * session's agents), whether its label shows now or not (one removed or not seen comes back: its row is re-rowed then).
 */
export function shareEntry(
	r: ListReads,
	here: Here,
	key: PartyKey,
	on: { readonly thing: ThingId; readonly given: ThingHere } | undefined,
): { readonly row: ShareRow; readonly named: readonly PartyKey[] } | undefined {
	const parties = r.rules.partiesOfKey(key);
	const role = r.rules.shareRole(parties, here.workspace, on);
	if (role.role === "none" || role.decided === null) return undefined;
	const party = partyOf(key);
	// A person's row read once: their name and their owner flag.
	const person = personOf(r.c, party);
	const owner = isOwner(person);
	const label = party.kind === "person" ? labelled(person) : labelOf(r, party, here.who);
	if (label === undefined) return undefined;
	const target: ThingOrWorkspaceId = on?.thing ?? here.workspace;
	// An owner's row is their Admin row at Pi, the one the flag writes (things-decisions 219, 267), whatever nearer
	// Admin row of theirs (a maker's, a group's) gives the same rung: its place and who set it. The rows stay as stored,
	// so one taken off as owner shows that nearer row again.
	const deciding = owner
		? { at: r.pi(), partyKey: key }
		: { at: role.decided.at as ThingOrWorkspaceId, partyKey: role.decided.partyKey as PartyKey };
	const atDeciding = r.c.roles.get(deciding);
	// The walk's Admin step is an elevation's, not an Admin row's there (an Editor row underneath decides nothing): it
	// gives the role, Admin, set by whoever gave it (target §11, "Elevations"); a cap from a thing above still limits it.
	const decidingElevation = owner
		? undefined
		: r.c.elevations.get({ at: asWorkspace(deciding.at), partyKey: deciding.partyKey });
	const byElevation = decidingElevation !== undefined && atDeciding?.role !== "admin";
	const elevated = byElevation ? decidingElevation : nearestElevation(r, here, key);
	const decided = byElevation ? undefined : atDeciding;
	// The deciding row's own rung (a None row decides no listed row: an Admin's passes it).
	const set = byElevation ? admin : decided === undefined || decided.role === "none" ? role.role : decided.role;
	// What the party's rows alone give it there, inherited ones included: what Share's role menu and plugin roles write
	// under an elevation (`RoleWrites.held`).
	const under = elevated === undefined ? undefined : r.rules.grantedRole(parties, here.workspace, on);
	const own = r.c.roles.get({ at: target, partyKey: key });
	const row: ShareRow = {
		partyKey: key,
		party,
		name: label.label,
		unnamed: label.unnamed,
		role: role.role,
		extras: [...(byElevation ? under!.extras : role.extras)],
		from: deciding.at === target ? null : (deciding.at as WorkspaceId),
		by: byElevation ? shareByOf(r, elevated!.by, here.who) : whyOf(r, decided, here.who),
		set,
		rowHere: own !== undefined,
		// A workspace's list names parties with a row of their own on its path, present there: their pages open (no walk).
		opens: party.kind !== "agent" && (on === undefined || opensHere(r, here, party)),
		extrasHere: own === undefined ? NO_EXTRAS : own.extras,
		owner,
		elevation:
			elevated === undefined
				? null
				: {
						from: fromOf(here, elevated.at),
						by: shareByOf(r, elevated.by, here.who),
						until: elevated.until,
						decides: byElevation,
						under: under!.role,
					},
	};
	// A group's elevation deciding a member's row names the group: its renewal re-rows the member's row (`world.ts`).
	const group = byElevation && deciding.partyKey !== key ? [deciding.partyKey] : [];
	return { row, named: [...setterOf(decided?.by), ...setterOf(elevated?.by), ...group] };
}

/** Party `key`'s elevation nearest `here`'s workspace on its path (`depths`: how far above it each place is), if any. */
function nearestElevation(r: ListReads, here: Here, key: PartyKey): ElevationLine | undefined {
	let nearest: ElevationLine | undefined;
	let distance = Number.POSITIVE_INFINITY;
	for (const [at, above] of here.depths) {
		if (above >= distance) continue;
		const row = r.c.elevations.get({ at, partyKey: key });
		if (row === undefined) continue;
		nearest = row;
		distance = above;
	}
	return nearest;
}

/**
 * The party who set a row or made a link as `by` names them (a person, a session's agents), whose label a row shows:
 * none for the system, a plugin, or none at all.
 */
export function setterOf(by: Source | undefined): readonly PartyKey[] {
	return by?.kind === "person" || by?.kind === "agent" ? [partyKey(by)] : [];
}

/** Who set role row `row` (`ShareBy`): its setter, or the link that wrote it and that link's maker. */
function whyOf(r: ListReads, row: RoleLine | undefined, who: Who): ShareBy {
	const setter = shareByOf(r, row?.by, who);
	return row?.source.kind === "invite" ? { kind: "link", maker: setter } : setter;
}

/**
 * Who set a role row or made a link (`by`), as Share names them (`ShareSetter`): a person (their name now; "someone
 * removed" once they are gone), a session's agents under the hidden-names rule, the system, a plugin. A row or link is
 * always set by one of these; any other source reads as removed.
 */
export function shareByOf(r: ListReads, by: Source | undefined, who: Who): ShareSetter {
	switch (by?.kind) {
		case "person": {
			const person = r.c.persons.get({ person: by.person });
			return person === undefined ? REMOVED : { kind: "person", person: by.person, name: person.name };
		}
		case "agent": {
			const label = labelOf(r, { kind: "agent", session: by.session }, who);
			return label === undefined
				? REMOVED
				: { kind: "agent", session: by.session, name: label.label, unnamed: label.unnamed };
		}
		case "system":
			return { kind: "system", as: by.as };
		case "plugin":
			return { kind: "plugin", plugin: by.plugin };
		default:
			return REMOVED;
	}
}

/** Who set a row no longer there to name. */
const REMOVED: ShareSetter = { kind: "removed" };

/** Party `party`'s person row (`undefined`: not a person, or gone). */
export function personOf(c: Pick<Caches, "persons">, party: Party): PersonLine | undefined {
	return party.kind === "person" ? c.persons.get({ person: party.person }) : undefined;
}

/** Whether `person` has the owner flag. */
export function isOwner(person: PersonLine | undefined): boolean {
	return person?.owner === 1;
}

/**
 * Person `person`'s row through a group, for the caller of `here` (target §10, §14: `Locate`'s `through`): when they
 * have no share row of their own here, through the one of their groups with a share row here whose members the caller
 * may see (`AccessRules.groupAccess`, met here), the nearest (the lowest depth of its `from`), then by key; the person
 * shows that group's `from`, and who set that group's row (`named`, as `shareEntry`). O(groups × depth) at worst.
 */
export function memberThrough(
	r: ListReads,
	here: Here,
	person: PersonId,
): { readonly row: ShareRow; readonly through: GroupId; readonly named: readonly PartyKey[] } | undefined {
	// Present there by who wins (their own None row removes them, whatever their groups' rows).
	const member = r.rules.who({ kind: "person", person });
	const role = r.rules.roleAt(member, here.workspace);
	if (role.role === "none") return undefined;
	const met: GroupMeeting = { kind: "met" };
	let best:
		| { readonly row: ShareRow; readonly named: readonly PartyKey[]; readonly group: GroupId; readonly depth: number }
		| undefined;
	for (const key of member.entries!.groups) {
		const entry = shareEntry(r, here, key, undefined);
		if (entry === undefined) continue;
		const { row, named } = entry;
		const depth = row.from === null ? 0 : here.depths.get(row.from)!;
		// Code-point order, as the World orders keys.
		if (best !== undefined && (depth > best.depth || (depth === best.depth && key > best.row.partyKey))) continue;
		// A person's entries name their groups by their keys.
		const { group } = partyOf(key) as { readonly kind: "group"; readonly group: GroupId };
		if (r.rules.groupAccess(group, here.who, met) === "none") continue;
		best = { row, named, group, depth };
	}
	if (best === undefined) return undefined;
	const party: Party = { kind: "person", person };
	const label = labelled(r.c.persons.get({ person }));
	if (label === undefined) return undefined;
	// The group's row decides (its role, where and by whom); the person's own fields are theirs: no row of their own
	// here (else they would be located by it), their page opening (here it does).
	const row: ShareRow = {
		...best.row,
		partyKey: partyKey(party),
		party,
		name: label.label,
		unnamed: false,
		rowHere: false,
		opens: true,
		extrasHere: NO_EXTRAS,
		owner: false,
	};
	// The group's elevation shown on the person's row: its renewal re-rows it (the group's own entry names no group).
	const named = best.row.elevation === null ? best.named : [...best.named, best.row.partyKey];
	return { row, through: best.group, named };
}

/**
 * Whether `party`'s page opens for the caller of `here` from its workspace (`Locate`'s rule, `locatedOf`): a person or
 * a group present there by a row of its own on the path, a person present only through a group whose members the
 * caller may see (`memberThrough`), or a group at its home for its manager, a member or an owner (`groupAtHome`); a
 * session's agents have no page.
 */
export function opensHere(r: ListReads, here: Here, party: Party): boolean {
	if (party.kind === "agent") return false;
	const key = partyKey(party);
	// A row of its own on the path: present by who wins there (an own None removes it, group rows below included).
	for (const at of here.depths.keys()) {
		if (r.c.roles.get({ at, partyKey: key }) === undefined) continue;
		if (r.rules.shareRole(r.rules.partiesOfKey(key), here.workspace, undefined).role !== "none") return true;
		break;
	}
	return party.kind === "person"
		? memberThrough(r, here, party.person) !== undefined
		: groupAtHome(r, here.workspace, party.group, here.who) !== undefined;
}

/**
 * Group `group`'s row when `workspace` is its home (its managing workspace; Pi for a group the people, a provider or a
 * plugin manage) and `who` sees it there as its manager, a member or an owner (`groupAccess` with no meeting: the
 * route through a place where both are present is that place's people list); else `undefined`. Where `Locate` places
 * a group with no people row (`located.ts`), and Share's `opens` for one. Keyed reads; the workspace's line is the
 * caller's to have found live.
 */
export function groupAtHome(r: ListReads, workspace: WorkspaceId, group: GroupId, who: Who): GroupLine | undefined {
	const row = r.c.groups.get({ group });
	if (row === undefined) return undefined;
	const { managedBy } = row;
	// The root is the one line with no parent (an empty id has no line: no home).
	const home =
		managedBy.kind === "workspace"
			? managedBy.workspace === workspace
			: r.c.workspaces.get({ workspace })?.parent === NO_PARENT;
	return home && r.rules.groupAccess(group, who, NO_MEETING) !== "none" ? row : undefined;
}

/** Its manager, a member or an owner. */
const NO_MEETING: GroupMeeting = { kind: "none" };

/**
 * A keyed value's source as its object names it: where one target sits (`Locate`), or where one thing lives for its
 * asker (`ThingPlace`).
 */
export type KeyedSource =
	| ({ readonly kind: "locate" } & LocateSource)
	| ({ readonly kind: "place" } & PlaceSource)
	| ({ readonly kind: "places" } & PlacesSource)
	| ({ readonly kind: "inherited" } & InheritedSource)
	| { readonly kind: "roles"; readonly workspace: WorkspaceId; readonly asker: Caller }
	| { readonly kind: "rolePersons"; readonly workspace: WorkspaceId; readonly asker: Caller };

/** A computed list's source as its object names it: which list, where, for whom, filtered how. */
export type ComputedSource =
	| ({ readonly list: "things" | "managed"; readonly workspace: WorkspaceId; readonly asker: Caller } & ThingsFilter)
	| { readonly list: "share"; readonly workspace: WorkspaceId; readonly asker: Caller; readonly thing: ThingId | "" }
	| ({ readonly list: "links" } & InviteLinksSource)
	| ({ readonly list: "allLinks"; readonly workspace: WorkspaceId } & AllLinksSource)
	| ({ readonly list: "allGroups"; readonly workspace: WorkspaceId } & AllGroupsSource)
	| ({ readonly list: "allPeople"; readonly workspace: WorkspaceId } & AllPeopleSource)
	| ({ readonly list: "picker" } & PickerSource)
	| ({ readonly list: "agents" } & AgentsSource)
	| ({ readonly list: "linkPeople" } & LinkPeopleSource)
	| ({ readonly list: "personRoles"; readonly workspace: WorkspaceId } & PersonRolesSource)
	| ({ readonly list: "inviteAgents" } & InviteAgentsSource)
	| ({ readonly list: "privateLeaving" } & PrivatePreviewSource)
	| ({ readonly list: "sessionElevations" } & SessionElevationsSource);

/**
 * The World's spec of `source`'s rows: where and for whom, its list's order, its rows computed over `r`, whole and by
 * key (a thing's for the things list, a party's for the share list and the picker, a link's for the invite links).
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
		case "share":
			return {
				...base,
				order: ShareRowOrder,
				compute: () => shareList(r, workspace, asker, source.thing),
				keyed: { kind: "parties", keyOf: partyKeyOf },
			};
		case "links":
			return {
				...base,
				order: LinkRowOrder,
				compute: () => inviteLinks(r, source),
				// Asked again whole, never patched by key (`world.ts`).
				keyed: undefined,
			};
		case "allLinks":
			return {
				...base,
				order: PiLinkRowOrder,
				compute: () => allInviteLinks(r, source),
				// Asked again whole, never patched by key (`world.ts`).
				keyed: undefined,
			};
		case "allGroups":
			return {
				...base,
				order: PiGroupRowOrder,
				compute: () => allGroups(r, source),
				keyed: undefined,
			};
		case "allPeople":
			return {
				...base,
				order: PiPersonRowOrder,
				compute: () => allPeople(r, source),
				keyed: undefined,
			};
		case "picker":
			return {
				...base,
				order: PickerRowOrder,
				compute: () => pickerList(r, source, r.pickerRead),
				keyed: { kind: "parties", keyOf: partyKeyOf },
			};
		case "agents":
			return {
				...base,
				order: AgentPickRowOrder,
				compute: () => agentsList(r, source, r.pickerRead),
				keyed: { kind: "parties", keyOf: partyKeyOf },
			};
		// The selected link's people, a person's roles and the confirmations' previews: asked again whole, never patched
		// by key (`world.ts`).
		case "linkPeople":
			return { ...base, order: LinkPersonOrder, compute: () => linkPeople(r, source), keyed: undefined };
		case "personRoles":
			return { ...base, order: PersonRoleRowOrder, compute: () => personRoles(r, source), keyed: undefined };
		case "inviteAgents":
			return { ...base, order: AgentsThingOrder, compute: () => inviteAgents(r, source), keyed: undefined };
		case "privateLeaving":
			return { ...base, order: PrivateLeavingOrder, compute: () => privateLeaving(r, source), keyed: undefined };
		case "sessionElevations":
			return {
				...base,
				order: AgentElevationOrder,
				compute: () => sessionElevations(r, source),
				keyed: undefined,
			};
	}
}

/** A thing row's key. */
const thingKey = (row: { readonly thing: ThingId }): ThingId => row.thing;

/** A party row's key. */
const partyKeyOf = (row: { readonly partyKey: PartyKey }): PartyKey => row.partyKey;
