// The elevations a session's agents hold, as the session's dock lists them (`SessionElevations`, target §11
// "Elevations"): a list the World keeps live while the dock holds it, computed from the caches for a reader present in
// the session, filed by its session and asked again as its elevations, its reader's roles or a name change
// (`world.ts`).

import { partyKey, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { shareCheck } from "./checks.ts";
import type { Caller } from "./contract.ts";
import { hereOf, type ListReads } from "./list-rows.ts";
import type { AgentElevation } from "./lists.ts";
import type { Computed } from "./world-rows.ts";

/** Which session's elevations, for whom. */
export type SessionElevationsSource = { readonly workspace: WorkspaceId; readonly asker: Caller };

/** No rows: the caller isn't present in the session. */
const NOTHING: Computed<never> = { rows: [], rowOf: () => undefined };

/**
 * The live elevations of `source.workspace`'s agents (index `byParty`), each place named where the caller is present
 * there, its giver by name, and whether the caller may take it back (Share there); none for a caller not present in
 * the session.
 */
export function sessionElevations(
	r: ListReads,
	{ workspace, asker }: SessionElevationsSource,
): Computed<AgentElevation> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return NOTHING;
	const agents = partyKey({ kind: "agent", session: sessionOf(workspace) });
	const rows: AgentElevation[] = [];
	for (const { at, by, until } of r.c.elevations.index("byParty").get(agents).values()) {
		const line = r.c.workspaces.get({ workspace: at });
		if (line === undefined) continue;
		const place = r.rules.presentAt(at, here.who) ? line.name : "";
		const giver = by.kind === "person" ? (r.c.persons.get({ person: by.person })?.name ?? "") : "";
		const takeBack = shareCheck({ workspace: at }, asker).allowed(r.rules);
		rows.push({ at, place, by: giver, until, takeBack });
	}
	return { rows, rowOf: () => undefined };
}
