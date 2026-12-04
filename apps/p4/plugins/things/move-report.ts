// What moving a workspace takes from it (target §8, "Moving a workspace"; `moves.ts`'s `MoveReport`), as the World has
// it at the report's turn: the things its sessions' agents get from above at the workspace now and would not get at its
// new parent (the lost set: usually a handful, a Coding's logins, machines, tools and Defaults; a thing of a kind that
// stacks `nearest` is replaced, not lost, where the agents get another of its kind at the new parent), and the parties
// present at the workspace now that are not at the new parent and have no entry of their own at it (they lose it; an
// owner never does: present everywhere by the owner route); what the workspace hides from above is no loss. Three answers of the World over its caches, memoized at containers (the
// workspace's own on its parent's): O(things and parties available there and at the new parent), never the subtree.
// Under the hidden-names rule a lost thing is named only where the caller is let in on it at the parent, a party only
// where the caller's people list there shows it; the rest are counted. The stored choices naming a lost thing are their
// plugins' (`thing-references.ts`).

import type { Caches } from "./caches.ts";
import type { Asker } from "./callers.ts";
import { partyOf } from "./contract.ts";
import { hereOf, type ListReads, peopleOf } from "./list-rows.ts";
import type { PartyRow } from "./lists.ts";
import type { LostThing, MovedUses } from "./moves.ts";

/** What a move takes from a workspace, found in the World (see the file's head). */
export type MoveLosses = { readonly things: readonly string[]; readonly parties: readonly string[] };

/** The Agents party, as an asker of the rules. */
const AGENTS: Asker = { kind: "agents" };

/**
 * What moving `workspace` (live, right below `parent`) to right below `to` takes from it, as the World has it now:
 * compared at the workspace itself, so what it hides from above (a party, a thing, everything with its switches) is no
 * loss. A thing is lost when the Agents get it at the workspace now, it is not linked there (its links move with it),
 * and they don't get it at `to`; a party when it is present at the workspace now, not at `to`, has no entry of its own
 * there, and is no owner.
 */
export function moveLosses(
	r: Pick<ListReads, "rules" | "c" | "kinds">,
	{ workspace, to }: { readonly workspace: string; readonly to: string },
): MoveLosses {
	const { rules, c } = r;
	const now = rules.accessOf(workspace);
	const after = rules.accessOf(to);
	const kinds = r.kinds();
	// The kinds stacking `nearest` the agents get a thing of at `to`: a thing of one of them from above is replaced.
	const replaced = new Set<string>();
	for (const [thing, given] of after.things) {
		if (kinds.stackingOf(given.kind) === "nearest" && rules.answer(to, thing, AGENTS) !== undefined) {
			replaced.add(given.kind);
		}
	}
	const things: string[] = [];
	for (const [thing, given] of now.things) {
		if (replaced.has(given.kind) || c.links.get({ workspace, thing }) !== undefined) continue;
		if (rules.answer(workspace, thing, AGENTS) === undefined) continue;
		if (rules.answer(to, thing, AGENTS) === undefined) things.push(thing);
	}
	const parties: string[] = [];
	for (const party of now.present) {
		if (after.present.has(party) || isOwner(c, party)) continue;
		if (c.members.get({ workspace, partyKey: party }) === undefined) parties.push(party);
	}
	return { things, parties };
}

/** Whether party `key` is a person with the owner flag (present wherever a workspace exists). */
function isOwner(c: Pick<Caches, "persons">, key: string): boolean {
	const party = partyOf(key);
	return party.kind === "person" && c.persons.get({ person: party.person })?.owner === 1;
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
