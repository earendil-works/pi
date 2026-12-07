// Where one target sits for a caller (`Locate`, target §14), computed on the server from the World's access rules over
// its caches, by key: O(depth), O(groups × depth) for a person found through a group, nothing listed. `locate.ts`
// holds the contract and its answer's shape; it is shared through `/v1` with the page, so the computation lives here,
// beside the lists' rows it reuses (`list-rows.ts`: the things list's row of a thing, Share's row of a party, the rule
// that hides a thing from all but a Hide holder).

import type { GroupId, PartyKey, PersonId, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import type { Who } from "./access-rules.ts";
import { type Caller, type Party, partyKey } from "./contract.ts";
import {
	EVERY_THING,
	hereOf,
	type ListReads,
	managedRow,
	memberThrough,
	shareEntry,
	shareRow,
	thingRow,
} from "./list-rows.ts";
import type { LocateAnswer, PathRow } from "./locate.ts";
import { NO_PARENT, opensWithOf } from "./tables.ts";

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
 * management row (placed `here`, `above` or `hidden`; bare for a manager not let in), the person's or group's share row (`people`; a person present
 * only through a group with a role here: their row through it, for a reader who may see that group's members,
 * `memberThrough`), or the workspace's own path row. A thing whose asker isn't present in its workspace but is let in on
 * it by a row on it (an invite to the thing) is located at its home only, its path all inert (`letInAtHome`). One
 * `denied` for every case no list would show (not present, not let in, hidden from a non-holder, gone, `under` not a
 * workspace on the path the asker is present in).
 */
export function locatedOf(r: ListReads, source: LocateSource): LocateAnswer {
	const here = hereOf(r, source.workspace, source.asker);
	if (here === undefined) return source.thing === "" ? DENIED : letInAtHome(r, source);
	const path = pathOf(r, source.workspace, here.who, source.under);
	if (path === undefined) return DENIED;
	if (source.thing !== "") {
		const row = managedRow(r, here, source.thing, EVERY_THING);
		if (row === undefined) return DENIED;
		const placement = row.hidden ? "hidden" : row.from === null ? "here" : "above";
		return { kind: "ready", placement, path, row };
	}
	if (source.person !== "" || source.group !== "") {
		const party: Party =
			source.person !== "" ? { kind: "person", person: source.person } : { kind: "group", group: source.group };
		// A row of Share's list is a party's with a row of its own on the path (as the list enumerates them).
		const key = partyKey(party);
		const own = path.some(({ workspace }) => r.c.roles.get({ at: workspace, partyKey: key }) !== undefined);
		const row = own ? shareRow(r, here, key, undefined) : undefined;
		if (row !== undefined) return { kind: "ready", placement: "people", path, row, through: null };
		// A person present only through a group: located for a reader who may see that group's members.
		const member = source.person === "" ? undefined : memberThrough(r, here, source.person);
		return member === undefined ? DENIED : { kind: "ready", placement: "people", path, ...member };
	}
	return { kind: "ready", placement: "workspace", path, row: path.at(-1)! };
}

const DENIED: LocateAnswer = { kind: "denied" };

/**
 * The parties `source`'s answer names besides its target (`Locate` of a person or a group): who set the deciding row
 * of the party's share row, or of the group's they are located through, whether their label shows now or not (their
 * label's change asks it again).
 */
export function locatedNamed(r: ListReads, source: LocateSource): readonly PartyKey[] {
	const here = hereOf(r, source.workspace, source.asker);
	if (here === undefined || (source.person === "" && source.group === "")) return [];
	const key = partyKey(
		source.person !== "" ? { kind: "person", person: source.person } : { kind: "group", group: source.group },
	);
	// As `locatedOf` finds the row: the party's own, with a row of its own on the path; else through a group.
	const own = [...here.depths.keys()].some((at) => r.c.roles.get({ at, partyKey: key }) !== undefined);
	const entry = own ? shareEntry(r, here, key, undefined) : undefined;
	if (entry !== undefined || source.person === "") return entry?.named ?? [];
	const member = memberThrough(r, here, source.person);
	if (member === undefined) return [];
	return shareEntry(r, here, partyKey({ kind: "group", group: member.through }), undefined)?.named ?? [];
}

/**
 * Thing `source.thing` for an asker not present in `source.workspace`: located when they are let in on it there, which
 * for a reader with no role there is only at the thing's home, by their row on it (target §11's rule (c): through a
 * place below, the thing's rows only add to a role there), its path's names theirs to see (the path to a thing they
 * have a row on, target §8), each inert unless present there; else `denied`. No other thing, list or workspace opens
 * for them through it.
 */
function letInAtHome(r: ListReads, source: LocateSource): LocateAnswer {
	const { workspace, thing } = source;
	const row = r.c.things.get({ thing });
	if (row === undefined) return DENIED;
	if (r.rules.answer(workspace, thing, source.asker) === undefined) return DENIED;
	const path = pathOf(r, workspace, r.rules.who(source.asker), source.under);
	if (path === undefined) return DENIED;
	const depths = r.rules.depths(workspace);
	return {
		kind: "ready",
		placement: "here",
		path,
		row: thingRow(r, { workspace, depths }, { row, at: workspace, hidden: false }),
	};
}

/**
 * The path rows from Pi down to `workspace`, each with whether `who` is present there; its names are shown, inert ones
 * too (workspace names on a reader's own path, target §8). `undefined` when `under` (`""`: none) isn't a workspace on it the asker is present in.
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
