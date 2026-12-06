// Where one target sits for a caller (`Locate`, target §14), computed on the server from the World's access rules over
// its caches, by key: O(depth), O(groups × depth) for a person found through a group, nothing listed. `locate.ts`
// holds the contract and its answer's shape; it is shared through `/v1` with the page, so the computation lives here,
// beside the lists' rows it reuses (`list-rows.ts`: the management row of a thing, the people row of a party, the rule
// that hides a thing from all but a Hide holder).

import type { GroupId, PersonId, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import type { Asker } from "./callers.ts";
import { type Party, partyKey } from "./contract.ts";
import {
	EVERY_THING,
	type Here,
	hereOf,
	type ListReads,
	managedRow,
	memberThrough,
	peopleOf,
	thingAt,
} from "./list-rows.ts";
import type { LocateAnswer, PathRow } from "./locate.ts";
import { NO_PARENT } from "./tables.ts";

/** Where one target sits, as `Locate` asks: from `workspace`, for `asker`, a thing, a person or a group (`""`: not). */
export type LocateSource = {
	readonly workspace: WorkspaceId;
	readonly asker: Asker;
	readonly thing: ThingId;
	readonly person: PersonId;
	readonly group: GroupId;
	readonly under: WorkspaceId;
};

/**
 * Where `source`'s target sits for its asker, by key, O(depth) (O(groups × depth) through a group): the path rows of
 * every workspace from Pi down to `workspace`, each saying whether the asker is present there, then the thing's
 * management row (placed `here`, `above` or `hidden`), the person's or group's people row (`people`; a person present
 * only through a group present here: their row through it, for a reader who may see that group's members,
 * `memberThrough`), or the workspace's own path row; one `denied` for every case no list would show (not present, not
 * let in without a management tick, hidden from a non-holder, gone, `under` not a workspace on the path the asker is
 * present in).
 */
export function locatedOf(r: ListReads, source: LocateSource): LocateAnswer {
	const here = hereOf(r, source.workspace, source.asker);
	const path = here === undefined ? undefined : pathOf(r, here, source.under);
	if (here === undefined || path === undefined) return DENIED;
	if (source.thing !== "") {
		const at = thingAt(r, here, source.thing, EVERY_THING);
		const row = at === undefined ? undefined : managedRow(r, here, at);
		if (at === undefined || row === undefined) return DENIED;
		const placement = at.hidden ? "hidden" : at.at === here.workspace ? "here" : "above";
		return { kind: "ready", placement, path, row };
	}
	if (source.person !== "" || source.group !== "") {
		const party: Party =
			source.person !== "" ? { kind: "person", person: source.person } : { kind: "group", group: source.group };
		const people = peopleOf(r, here);
		const row = people.rowOf(partyKey(party));
		if (row !== undefined) return { kind: "ready", placement: "people", path, row, through: null };
		// A person present only through a group: located for a reader who may see that group's members.
		const member = source.person === "" ? undefined : memberThrough(r, here, people, source.person);
		return member === undefined ? DENIED : { kind: "ready", placement: "people", path, ...member };
	}
	return { kind: "ready", placement: "workspace", path, row: path.at(-1)! };
}

const DENIED: LocateAnswer = { kind: "denied" };

/**
 * The path rows from Pi down to the asker's workspace, each with whether the asker is present there (the workspace
 * itself is: `hereOf` admitted them); its names are shown, inert ones too (workspace names on a reader's own path,
 * target §8). `undefined` when `under` (`""`: none) isn't a workspace on it the asker is present in.
 */
function pathOf(r: ListReads, here: Here, under: string): PathRow[] | undefined {
	const rows: PathRow[] = [];
	for (let at = here.workspace; at !== NO_PARENT; ) {
		const { kind, name, parent } = r.c.workspaces.get({ workspace: at })!;
		rows.push({ workspace: at, kind, name, present: at === here.workspace || r.rules.presentAt(at, here.who) });
		at = parent;
	}
	rows.reverse();
	if (under !== "" && !rows.some(({ workspace, present }) => workspace === under && present)) return undefined;
	return rows;
}
