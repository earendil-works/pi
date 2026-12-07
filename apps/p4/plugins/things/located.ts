// Where one target sits for a caller (`Locate`, target §14), computed on the server from the World's access rules over
// its caches, by key: O(depth), O(groups × depth) for a person found through a group, nothing listed. `locate.ts`
// holds the contract and its answer's shape; it is shared through `/v1` with the page, so the computation lives here,
// beside the lists' rows it reuses (`list-rows.ts`: the things list's row of a thing, Share's row of a party, the rule
// that hides a thing from all but a Hide holder).

import type { GroupId, PersonId, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { type Caller, type Party, partyKey } from "./contract.ts";
import { EVERY_THING, type Here, hereOf, type ListReads, managedRow, memberThrough, shareRow } from "./list-rows.ts";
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
 * `memberThrough`), or the workspace's own path row; one `denied` for every case no list would show (not present, not
 * let in, hidden from a non-holder, gone, `under` not a workspace on the path the asker is present in).
 */
export function locatedOf(r: ListReads, source: LocateSource): LocateAnswer {
	const here = hereOf(r, source.workspace, source.asker);
	const path = here === undefined ? undefined : pathOf(r, here, source.under);
	if (here === undefined || path === undefined) return DENIED;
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
 * The path rows from Pi down to the asker's workspace, each with whether the asker is present there (the workspace
 * itself is: `hereOf` admitted them); its names are shown, inert ones too (workspace names on a reader's own path,
 * target §8). `undefined` when `under` (`""`: none) isn't a workspace on it the asker is present in.
 */
function pathOf(r: ListReads, here: Here, under: string): PathRow[] | undefined {
	const rows: PathRow[] = [];
	for (let at = here.workspace; at !== NO_PARENT; ) {
		const line = r.c.workspaces.get({ workspace: at })!;
		const present = at === here.workspace || r.rules.presentAt(at, here.who);
		rows.push({ workspace: at, kind: line.kind, name: line.name, present, opensWith: opensWithOf(line) });
		at = line.parent;
	}
	rows.reverse();
	if (under !== "" && !rows.some(({ workspace, present }) => workspace === under && present)) return undefined;
	return rows;
}
