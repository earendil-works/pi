// What moving a workspace takes from it (target §8, "Moving a workspace"; `moves.ts`'s `MoveReport`), as the World has
// it at the report's turn: the things its sessions' agents get from above at its parent now and would not get at its
// new parent (the lost set: usually a handful, a Coding's logins, machines, tools and Defaults; a thing of a kind that
// stacks `nearest` is replaced, not lost, where the agents get another of its kind at the new parent), and the parties
// present at its parent that are not at the new one and have no entry of their own at it (they lose it). Two answers
// of the World over its caches, memoized at containers: O(things and parties available at the two parents), never the
// subtree. Under the hidden-names rule a lost thing is named only where the caller is let in on it at the parent, a
// party only where the caller's people list there shows it; the rest are counted. The stored choices naming a lost
// thing are their plugins' (`thing-references.ts`).

import type { Asker } from "./callers.ts";
import { hereOf, type ListReads, peopleOf } from "./list-rows.ts";
import type { PartyRow } from "./lists.ts";
import type { LostThing, MovedUses } from "./moves.ts";

/** What a move takes from a workspace, found in the World (see the file's head). */
export type MoveLosses = { readonly things: readonly string[]; readonly parties: readonly string[] };

/** The Agents party, as an asker of the rules. */
const AGENTS: Asker = { kind: "agents" };

/** What moving `workspace` (live, right below `parent`) to right below `to` takes from it, as the World has it now. */
export function moveLosses(
	r: Pick<ListReads, "rules" | "c" | "kinds">,
	{ parent, workspace, to }: { readonly parent: string; readonly workspace: string; readonly to: string },
): MoveLosses {
	const { rules, c } = r;
	const before = rules.accessOf(parent);
	const after = rules.accessOf(to);
	const kinds = r.kinds();
	// The kinds stacking `nearest` the agents get a thing of at `to`: a thing of one of them from the parent is replaced.
	const replaced = new Set<string>();
	for (const [thing, given] of after.things) {
		if (kinds.stackingOf(given.kind) === "nearest" && rules.answer(to, thing, AGENTS) !== undefined) {
			replaced.add(given.kind);
		}
	}
	const things: string[] = [];
	for (const [thing, given] of before.things) {
		if (replaced.has(given.kind) || rules.answer(parent, thing, AGENTS) === undefined) continue;
		if (rules.answer(to, thing, AGENTS) === undefined) things.push(thing);
	}
	const parties: string[] = [];
	for (const party of before.present) {
		if (after.present.has(party)) continue;
		if (c.members.get({ workspace, partyKey: party }) === undefined) parties.push(party);
	}
	return { things, parties };
}

/** The part of a move's report the World answers: `losses` named or counted for `caller` at `parent`, and the uses. */
export type ReportedLosses = {
	readonly things: LostThing[];
	readonly unseenThings: number;
	readonly parties: PartyRow[];
	readonly unseenParties: number;
	readonly groupUses: MovedUses;
};

/**
 * `losses` as `caller` may read them at `parent` (see the file's head): each lost thing named when its answer there
 * is the caller's, each party when the caller's people list there has its row; the rest counted.
 */
export function reportedLosses(
	r: ListReads,
	parent: string,
	caller: Asker,
	losses: MoveLosses,
	groupUses: MovedUses,
): ReportedLosses {
	const things: LostThing[] = [];
	let unseenThings = 0;
	for (const thing of losses.things) {
		const row = r.c.things.get({ thing });
		if (row === undefined || r.rules.answer(parent, thing, caller) === undefined) unseenThings++;
		else things.push({ id: thing, kind: row.kind, name: row.name });
	}
	const here = hereOf(r, parent, caller);
	const people = here === undefined ? undefined : peopleOf(r, here);
	const parties: PartyRow[] = [];
	let unseenParties = 0;
	for (const key of losses.parties) {
		const row = people?.rowOf(key);
		if (row === undefined) unseenParties++;
		else parties.push(row);
	}
	return { things, unseenThings, parties, unseenParties, groupUses };
}
