// Which sessions' agents the picker offers one caller, decided for all of them at once (`picker.ts`'s agents list):
// the rule `AccessRules.offers` checks for one party by key (an agent present by a row of its own somewhere the caller
// is present; target §10, §14, who wins §11), computed over the agents' role rows the list found on the workspaces on
// the caller's places' paths and below them, with no walk per place of the caller's. Every row that can decide an
// agent's presence where the caller is present sits there: the caller is present only at or below their places, and an
// agent's row reaches a workspace only from that workspace's path.
//
// For each of the caller's places, counted at every workspace on its path from it up to Pi: how many places sit there
// or below (`all`), and how many of them a row there reaches, no Private place between (`open`: a place's own Private
// stops what comes from above it, the place where a row sits doesn't). A row of an agent's at workspace W then offers it
// when the caller is present at W itself, or, for an Admin row (it passes None and Private), when any of the caller's
// places sits at or below W; for another rung, when some place W reaches is not below a nearer row of the same agent
// (that row decides there instead: a None takes the agent out, another rung is its own row's question): `open` at W
// less `open` at each nearer row W reaches. One pass over the places and their paths, then a few reads per agent row.

import type { PartyKey, WorkspaceId } from "@earendil-works/p4/v1";
import type { Offering } from "./access-rules.ts";
import type { WorkspaceLine } from "./caches.ts";
import type { ListReads } from "./list-rows.ts";
import type { Role } from "./rungs.ts";
import { NO_PARENT } from "./tables.ts";

/** An agent's role row as the agents list found it: the workspace's line and its rung. */
export type AgentGrant = { readonly line: WorkspaceLine; readonly role: Role };

/**
 * The agents `grants` (each agent's role rows on the caller's places' paths and below them, by party key) that
 * `offering`'s caller is offered: those `AccessRules.offers` offers, decided over these rows (see the file's head).
 */
export function offeredAgents(
	r: ListReads,
	offering: Offering,
	grants: ReadonlyMap<PartyKey, readonly AgentGrant[]>,
): Set<PartyKey> {
	const counts = placeCounts(r, offering.places);
	const present = (workspace: WorkspaceId) => r.rules.presentAt(workspace, offering.who);
	const offered = new Set<PartyKey>();
	for (const [key, rows] of grants) if (rows.some((row) => offers(r, row, rows, counts, present))) offered.add(key);
	return offered;
}

/** The caller's places counted at each workspace on their paths (see the file's head). */
type Counts = { readonly all: ReadonlyMap<WorkspaceId, number>; readonly open: ReadonlyMap<WorkspaceId, number> };

/** `places` counted at every workspace from each up to Pi: all of them, and those no Private place stops (`Counts`). */
function placeCounts(r: ListReads, places: readonly WorkspaceLine[]): Counts {
	const all = new Map<WorkspaceId, number>();
	const open = new Map<WorkspaceId, number>();
	for (const place of places) {
		let reached = true;
		for (let line: WorkspaceLine | undefined = place; line !== undefined; line = parentOf(r, line)) {
			all.set(line.workspace, (all.get(line.workspace) ?? 0) + 1);
			if (reached) open.set(line.workspace, (open.get(line.workspace) ?? 0) + 1);
			// A Private workspace stops the rows above it from reaching it and what is below.
			if (line.private) reached = false;
		}
	}
	return { all, open };
}

/** Whether the agent's row `row` (one of `rows`, all its rows found) offers it where the caller is (file's head). */
function offers(
	r: ListReads,
	row: AgentGrant,
	rows: readonly AgentGrant[],
	{ all, open }: Counts,
	present: (workspace: WorkspaceId) => boolean,
): boolean {
	const { line, role } = row;
	if (role === "none") return false;
	if (role === "admin") return (all.get(line.workspace) ?? 0) > 0 || present(line.workspace);
	// The agent's own row decides at its workspace: present there wherever the caller is.
	if (present(line.workspace)) return true;
	let reached = open.get(line.workspace) ?? 0;
	for (const nearer of nearestBelow(line, rows)) {
		if (reaches(r, nearer, line)) reached -= open.get(nearer.workspace) ?? 0;
	}
	return reached > 0;
}

/** The lines of `rows` strictly below `line` that no other of them is above. */
function nearestBelow(line: WorkspaceLine, rows: readonly AgentGrant[]): WorkspaceLine[] {
	const below = rows
		.map((each) => each.line)
		.filter((each) => each.workspace !== line.workspace && each.pathText.startsWith(line.pathText))
		.sort((a, b) => (a.pathText < b.pathText ? -1 : a.pathText > b.pathText ? 1 : 0));
	const nearest: WorkspaceLine[] = [];
	// In path order a line below another comes right after it: one pass keeps the topmost.
	for (const each of below) {
		const last = nearest.at(-1);
		if (last === undefined || !each.pathText.startsWith(last.pathText)) nearest.push(each);
	}
	return nearest;
}

/** Whether a row at `above` reaches `below` (a workspace under it): no Private workspace from `below` up to `above`. */
function reaches(r: ListReads, below: WorkspaceLine, above: WorkspaceLine): boolean {
	for (
		let line: WorkspaceLine | undefined = below;
		line !== undefined && line.workspace !== above.workspace;
		line = parentOf(r, line)
	) {
		if (line.private) return false;
	}
	return true;
}

/** `line`'s parent's line (`undefined` at Pi). */
function parentOf(r: ListReads, line: WorkspaceLine): WorkspaceLine | undefined {
	return line.parent === NO_PARENT ? undefined : r.c.workspaces.get({ workspace: line.parent });
}
