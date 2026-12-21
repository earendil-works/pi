// Where one target sits for a caller (`Locate`, target §14) and where one thing lives for them (`ThingPlace`).
// Computed on the server from the World's caches by key: O(depth), O(groups × depth) for a person found through a
// group, nothing listed. The contract (`locate.ts`) is shared through `/v1` with the page, so the computation lives
// here, beside the lists' rows it reuses.

import type { GroupId, KindName, PersonId, Static, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { placeShortfall, type Who } from "./access-rules.ts";
import type { GroupLine } from "./caches.ts";
import { type Caller, type Party, partyKey } from "./contract.ts";
import type { GroupInfo } from "./group.ts";
import {
	EVERY_THING,
	groupAtHome,
	hereAs,
	type ListReads,
	managedRow,
	memberThrough,
	shareEntry,
	thingRow,
} from "./list-rows.ts";
import type { LocateAnswer, PathRow } from "./locate.ts";
import { ticksAt } from "./rung-table.ts";
import type { Rung } from "./rungs.ts";
import { NO_PARENT, opensWithOf } from "./tables.ts";
import type { PlacedAnswer } from "./thing-place.ts";
import type { ComputedValue } from "./world-rows.ts";

/** Where one target sits, as `Locate` asks: from `workspace`, for `asker`, a thing, a person or a group (`""`: not). */
export type LocateSource = {
	readonly workspace: WorkspaceId;
	readonly asker: Caller;
	readonly thing: ThingId;
	readonly person: PersonId;
	readonly group: GroupId;
	readonly under: WorkspaceId;
};

/**
 * Where `source`'s target sits for its asker, by key, O(depth) (O(groups × depth) through a group): the path rows of
 * every workspace from Pi down to `workspace`, each saying whether the asker is present there, then the thing's
 * management row (placed `here`, `above` or `hidden`; bare for a manager not let in), the person's or group's share
 * row (`people`; a person present only through a group with a role here: their row through it, for a reader who may
 * see that group's members, `memberThrough`), or the workspace's own path row. A thing whose asker isn't present in
 * its workspace but is let in on it by a row on it (an invite to the thing) is located at its home only, its path all
 * inert (`letInAtHome`); a group with no people row for the asker there is located at its home as itself, for its
 * manager, its members and the owners (`groupAtHome`). One `denied` for every case no list would show (not present,
 * not let in, hidden from a non-holder, gone, `under` not a workspace on the path the asker is present in). Beside it,
 * the parties the answer names besides its target: who set the deciding row of a person's or group's share row (of the
 * group's they are located through), whether their label shows now or not (their label's change asks it again).
 */
export function locatedOf(r: ListReads, source: LocateSource): ComputedValue<LocateAnswer> {
	// The asker read once, for every route.
	const who = r.rules.who(source.asker);
	const here = hereAs(r, source.workspace, who);
	if (here === undefined) {
		if (source.thing !== "") return unnamed(letInAtHome(r, source, who));
		return unnamed(source.group === "" ? DENIED : groupNotPresent(r, source, who));
	}
	const path = pathOf(r, source.workspace, who, source.under);
	if (path === undefined) return unnamed(DENIED);
	if (source.thing !== "") {
		const row = managedRow(r, here, source.thing, EVERY_THING);
		if (row === undefined) return unnamed(DENIED);
		const placement = row.hidden ? "hidden" : row.from === null ? "here" : "above";
		return unnamed({ kind: "ready", placement, path, row });
	}
	if (source.person !== "" || source.group !== "") {
		const party: Party =
			source.person !== "" ? { kind: "person", person: source.person } : { kind: "group", group: source.group };
		// A row of Share's list is a party's with a row of its own on the path (as the list enumerates them).
		const key = partyKey(party);
		const own = path.some(({ workspace }) => r.c.roles.get({ at: workspace, partyKey: key }) !== undefined);
		const entry = own ? shareEntry(r, here, key, undefined) : undefined;
		if (entry !== undefined)
			return {
				value: { kind: "ready", placement: "people", path, row: entry.row, through: null },
				named: entry.named,
			};
		if (source.person === "") {
			const row = groupAtHome(r, source.workspace, source.group, who);
			return unnamed(row === undefined ? DENIED : { kind: "ready", placement: "group", path, row: infoOf(row) });
		}
		// A person present only through a group: located for a reader who may see that group's members.
		const member = memberThrough(r, here, source.person);
		if (member === undefined) return unnamed(DENIED);
		const { row, through, named } = member;
		return { value: { kind: "ready", placement: "people", path, row, through }, named };
	}
	return unnamed({ kind: "ready", placement: "workspace", path, row: path.at(-1)! });
}

const DENIED: LocateAnswer = { kind: "denied" };

/** Where one thing lives, as `ThingPlace` asks: which thing, for `asker`. */
export type PlaceSource = { readonly thing: ThingId; readonly asker: Caller };

/**
 * Where `source`'s thing lives for its asker: its place (one keyed read), when their role on it there gives them a
 * tick (rule (c) with X = L: the walk from the thing's own rows up from its place; a None row on it takes them out);
 * else one `denied` for every case (gone, its place archived or below a cut line, no role there, no tick of its kind
 * for them). Keyed reads only, O(depth): the place row already names the thing's place and kind, and a thing is never
 * hidden at its own place, so nothing else living there is read.
 */
export function placedOf(r: ListReads, source: PlaceSource): ComputedValue<PlacedAnswer> {
	const { thing, asker } = source;
	const place = r.c.places.get({ thing });
	// Its place's line and every one above it live (the server's role reads no line: checked here for everyone).
	if (place === undefined || r.rules.walkOf(place.workspace) === undefined) return NOT_PLACED;
	const who = r.rules.who(asker);
	const { role, extras } = r.rules.roleOn(who, place.workspace, thing, { kind: place.kind, at: place.workspace });
	if (role === "none" || ticksAt(r.kinds().tableOf(place.kind), role, who.audience, extras).size === 0)
		return NOT_PLACED;
	return { value: { kind: "ready", workspace: place.workspace }, named: [] };
}

const NOT_PLACED: ComputedValue<PlacedAnswer> = { value: { kind: "denied" }, named: [] };

/** What placing a thing of one kind at one workspace asks of `asker`, as `PlaceNeeds` asks it. */
export type PlacesSource = { readonly workspace: WorkspaceId; readonly thingKind: KindName; readonly asker: Caller };

/**
 * The rung `source`'s asker lacks at its workspace to hide or show, move or remove a thing of its kind there
 * (`placeShortfall`), `null` when none. Keyed by the kind alone: no thing is read, so it tells nothing of any.
 */
export function placesOf(r: ListReads, source: PlacesSource): ComputedValue<Rung | null> {
	const lacking = placeShortfall(r.rules, r.rules.who(source.asker), source.workspace, source.thingKind);
	return lacking === undefined ? NOTHING_LACKING : { value: lacking, named: [] };
}

const NOTHING_LACKING: ComputedValue<Rung | null> = { value: null, named: [] };

/** An answer naming no party besides its target. */
function unnamed(value: LocateAnswer): ComputedValue<LocateAnswer> {
	return { value, named: [] };
}

/**
 * Thing `source.thing` for an asker not present in `source.workspace`: located when they are let in on it there, which
 * for a reader with no role there is only at the thing's home, by their row on it (target §11's rule (c): through a
 * place below, the thing's rows only add to a role there), its path's names theirs to see (the path to a thing they
 * have a row on, target §8), each inert unless present there; else `denied`. No other thing, list or workspace opens
 * for them through it.
 */
function letInAtHome(r: ListReads, source: LocateSource, who: Who): LocateAnswer {
	const { workspace, thing } = source;
	const row = r.c.things.get({ thing });
	if (row === undefined) return DENIED;
	const answer = r.rules.answer(workspace, thing, source.asker);
	if (answer === undefined) return DENIED;
	const path = pathOf(r, workspace, who, source.under);
	if (path === undefined) return DENIED;
	const depths = r.rules.depths(workspace);
	return {
		kind: "ready",
		placement: "here",
		path,
		// Not present here: no Share here, so none on the thing.
		row: thingRow(
			r,
			{ workspace, depths },
			{ row, at: workspace, hidden: false },
			false,
			answer.ticks,
			placeShortfall(r.rules, who, workspace, row.kind) === undefined,
		),
	};
}

/**
 * Group `source.group` at `source.workspace` for an asker (`who`) not present there: located as itself (`group`, its
 * info) at its home for its manager, a member or an owner (`groupAtHome`), every row of its path inert where they
 * aren't present (a member present nowhere there); else `denied`. So every group's page opens for those, whether it
 * has a role anywhere or not, and wherever they are.
 */
function groupNotPresent(r: ListReads, source: LocateSource, who: Who): LocateAnswer {
	const { workspace } = source;
	// Its line and every one above it live (an archived or cut workspace has no path).
	if (r.rules.walkOf(workspace) === undefined) return DENIED;
	const row = groupAtHome(r, workspace, source.group, who);
	if (row === undefined) return DENIED;
	const path = pathOf(r, workspace, who, source.under);
	return path === undefined ? DENIED : { kind: "ready", placement: "group", path, row: infoOf(row) };
}

/** A group's info as `Group` has it, from its row. */
function infoOf({ group, name, managedBy }: GroupLine): Static<typeof GroupInfo> {
	return { group, name, managedBy };
}

/**
 * The path rows from Pi down to `workspace`, each with whether `who` is present there; its names are shown, inert ones
 * too (workspace names on a reader's own path, target §8). `undefined` when `under` (`""`: none) isn't a workspace on
 * it the asker is present in.
 */
function pathOf(r: ListReads, workspace: WorkspaceId, who: Who, under: string): PathRow[] | undefined {
	const rows: PathRow[] = [];
	for (let at = workspace; at !== NO_PARENT; ) {
		const line = r.c.workspaces.get({ workspace: at })!;
		const present = r.rules.presentAt(at, who);
		rows.push({ workspace: at, kind: line.kind, name: line.name, present, opensWith: opensWithOf(line) });
		at = line.parent;
	}
	rows.reverse();
	if (under !== "" && !rows.some(({ workspace, present }) => workspace === under && present)) return undefined;
	return rows;
}
