// What moving a workspace takes from it (target §8, "Moving a workspace"; ERNDL-1343's pre-move report): the things
// its sessions' agents get from above at its parent now and would not get at its new parent (the lost set: usually a
// handful, a Coding's logins, machines, tools and Defaults), and the parties present at its parent that are not at the
// new one and have no entry of their own at it (they lose it). Two answers of the World over its caches, memoized at
// containers: O(things and parties available at the two parents), never the subtree. The choices that name a lost
// thing (a session's location, model, Defaults) live in their plugins' stores, each found there by an index keyed by
// the thing it names (the prototype's bench stands one in).

import type { AccessRules } from "./access-rules.ts";
import type { Caches } from "./caches.ts";

/** What a move takes from a workspace (see the file's head). */
export type MoveLosses = { readonly things: readonly string[]; readonly parties: readonly string[] };

/** The Agents party, as an asker of the rules. */
const AGENTS = { kind: "agents" } as const;

/** What moving `workspace` (live) to right below `to` takes from it (see the file's head), as the World has it now. */
export function moveLosses(
	rules: AccessRules,
	c: Pick<Caches, "workspaces" | "members">,
	{ workspace, to }: { readonly workspace: string; readonly to: string },
): MoveLosses {
	const parent = c.workspaces.get({ workspace })!.parent;
	const before = rules.accessOf(parent);
	const after = rules.accessOf(to);
	const things: string[] = [];
	for (const thing of before.things.keys()) {
		if (rules.answer(parent, thing, AGENTS) === undefined) continue;
		if (rules.answer(to, thing, AGENTS) === undefined) things.push(thing);
	}
	const parties: string[] = [];
	for (const party of before.present) {
		if (after.present.has(party)) continue;
		if (c.members.get({ workspace, partyKey: party }) === undefined) parties.push(party);
	}
	return { things, parties };
}
