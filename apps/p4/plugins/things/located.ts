// Where one target sits for a caller (`Locate`, target §14), computed on the server from the World's access rules over
// its caches, by key: O(depth), nothing listed. `locate.ts` holds the contract and its answer's shape; it is shared
// through `/v1` with the page, so the computation lives here, beside the lists' rows it reuses (`list-rows.ts`: the
// management row of a thing, the people row of a party, the rule that hides a thing from all but a Hide holder).

import type { Asker } from "./callers.ts";
import { type Party, partyKey } from "./contract.ts";
import { EVERY_THING, type Here, hereOf, type ListReads, managedRow, peopleOf, thingAt } from "./list-rows.ts";
import type { ChildRow } from "./lists.ts";
import type { LocateAnswer } from "./locate.ts";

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
 * Where `source`'s target sits for its asker, by key, O(depth): the child rows of the unbroken chain of workspaces
 * they are present in ending at `workspace` (from `under` when it is on that chain), then the thing's management row
 * (placed `here`, `above` or `hidden`), the person's or group's people row (`people`), or the workspace's own child
 * row; one `denied` for every case no list would show (not present, not let in without a management tick, hidden from
 * a non-holder, gone, not under `under`).
 */
export function locatedOf(r: ListReads, source: LocateSource): LocateAnswer {
	const here = hereOf(r, source.workspace, source.asker);
	const path = here === undefined ? undefined : chainOf(r, here, source.under);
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
