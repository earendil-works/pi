// What moving a workspace takes from it (target §8, "Moving a workspace"; `moves.ts`'s `MoveReport`), as the World has
// it at the report's turn: the things a session's own agents there get from above now and would not get at its new
// parent (the lost set: usually a handful, a Coding's logins, machines, tools and Defaults; a thing of an `override`
// kind is replaced, not lost, where another of its kind comes down at the new parent), and the parties with a role
// there now through a row above it that would have none at the new place (they lose it; an owner never does: their
// Admin row at Pi holds everywhere); what the workspace hides from above is no loss. Answers of the World over its
// caches: O(things available there and at the new parent, rows on the two paths), never the subtree. Under the
// hidden-names rule a lost thing is named only where the caller is let in on it at the parent, a party only where the
// caller's share list there shows it; the rest are counted. The stored choices naming a lost thing are their plugins'
// (`thing-references.ts`).

import type { PartyKey, ThingId, ThingOrWorkspaceId, WorkspaceId } from "@earendil-works/p4/v1";
import type { Caller } from "./contract.ts";
import { hereOf, type ListReads, shareRow } from "./list-rows.ts";
import type { LostParty, LostThing, MovedUses } from "./moves.ts";
import { roleAt } from "./role-at.ts";

/** What a move takes from a workspace, found in the World (see the file's head). */
export type MoveLosses = { readonly things: readonly ThingId[]; readonly parties: readonly PartyKey[] };

/**
 * What moving `workspace` (live, right below `parent`) to right below `to` takes from it, as the World has it now:
 * compared at the workspace itself, so what it hides from above is no loss. A thing is lost when it comes down to the
 * workspace now and a session's own agents there get a tick on it (`newAgentsTicks`), and it doesn't come down at `to`
 * (one of an `override` kind another of which comes down at `to` is replaced); a party when a row above the workspace
 * gives it a role there now and the same rows on the new path give it none.
 */
export function moveLosses(
	r: Pick<ListReads, "rules" | "c" | "kinds">,
	{ workspace, to }: { readonly workspace: WorkspaceId; readonly to: WorkspaceId },
): MoveLosses {
	const { rules, c } = r;
	const now = rules.accessOf(workspace);
	const after = rules.accessOf(to);
	const kinds = r.kinds();
	// The `override` kinds of which a thing comes down at `to`: a thing of one of them from above is replaced.
	const replaced = new Set<string>();
	for (const given of after.things.values()) if (kinds.overrides(given.kind)) replaced.add(given.kind);
	const things: ThingId[] = [];
	for (const [thing, given] of now.things) {
		if (given.at === workspace || replaced.has(given.kind) || after.things.has(thing)) continue;
		if (rules.newAgentsTicks(workspace, thing).length > 0) things.push(thing);
	}
	const line = c.workspaces.get({ workspace })!;
	const before = rules.walkOf(workspace)!;
	const moved = [{ at: workspace, private: line.private }, ...rules.walkOf(to)!];
	const rowOf = (at: string, key: string) => c.roles.get({ at: at as ThingOrWorkspaceId, partyKey: key as PartyKey });
	const parties: PartyKey[] = [];
	const seen = new Set<PartyKey>();
	for (const { at } of before.slice(1)) {
		for (const { partyKey } of c.roles
			.index("here")
			.get(at as WorkspaceId)
			.values()) {
			if (seen.has(partyKey)) continue;
			seen.add(partyKey);
			const of = rules.partiesOfKey(partyKey);
			if (roleAt(of, before, rowOf).role !== "none" && roleAt(of, moved, rowOf).role === "none")
				parties.push(partyKey);
		}
	}
	return { things, parties };
}

/** The part of a move's report the World answers: `losses` named or counted for `caller` at `parent`, and the uses. */
export type ReportedLosses = {
	readonly things: LostThing[];
	readonly unseenThings: number;
	readonly parties: LostParty[];
	readonly unseenParties: number;
	readonly groupUses: MovedUses;
};

/**
 * `losses` as `caller` may read them at `parent` (see the file's head): each lost thing named when its answer there
 * is the caller's, each party when the caller's share list there has its row; the rest counted.
 */
export function reportedLosses(
	r: ListReads,
	parent: WorkspaceId,
	caller: Caller,
	losses: MoveLosses,
	groupUses: MovedUses,
): ReportedLosses {
	const things: LostThing[] = [];
	let unseenThings = 0;
	for (const thing of losses.things) {
		const row = r.c.things.get({ thing });
		if (row === undefined || r.rules.answer(parent, thing, caller) === undefined) unseenThings++;
		else things.push({ thing, kind: row.kind, name: row.name });
	}
	const here = hereOf(r, parent, caller);
	const parties: LostParty[] = [];
	let unseenParties = 0;
	for (const key of losses.parties) {
		const row = here === undefined ? undefined : shareRow(r, here, key, undefined);
		if (row === undefined) unseenParties++;
		else {
			// The report's row has no `owner` (no lost party is one: their Admin row at Pi holds everywhere); it has what the
			// party would have at the parent without its own row there, and keep were the parent Private.
			const { owner: _, ...lost } = row;
			const of = r.rules.partiesOfKey(key);
			const inherited = r.rules.inheritedRole(of, parent, undefined);
			parties.push({
				...lost,
				// The walks keep places as text (`role-at.ts`); a row above a workspace is on a workspace.
				inherited:
					inherited.role === "none" || inherited.decided === null
						? null
						: { role: inherited.role, from: inherited.decided.at as WorkspaceId },
				whenPrivate: r.rules.whenPrivateRole(of, parent, undefined).role,
			});
		}
	}
	return { things, unseenThings, parties, unseenParties, groupUses };
}
