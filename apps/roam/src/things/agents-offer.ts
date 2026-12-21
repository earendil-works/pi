// Which sessions' agents the picker offers one caller, decided for all of them at once (`picker.ts`'s agents list):
// the rule `AccessRules.offers` checks for one party by key (an agent present by a row of its own somewhere the caller
// is present; target §10, §14, who wins §11), computed over the agents' role rows the list found on the workspaces on
// the caller's places' paths and below them, with no walk per place of the caller's. Every row that can decide an
// agent's presence where the caller is present sits there: the caller is present only at or below their places, and an
// agent's row reaches a workspace only from that workspace's path.
//
// For each of the caller's places, counted at every workspace on its path from it up to Pi: how many places sit there
// or below (`all`), and how many of them a row there reaches, no Private place between (`open`: a place's own Private
// stops what comes from above it, the place where a row sits doesn't). A row of an agent's at workspace W then offers
// it when the caller is present at W itself, or, for an Admin row (it passes None and Private), when any of the
// caller's places sits at or below W; for another rung, when some place W reaches is not below a nearer row of the same
// agent (that row decides there instead: a None takes the agent out, another rung is its own row's question): `open` at
// W less `open` at each nearer row right below it that W reaches. Each row finds the row it is nearer to by one walk up
// its own path (to the agent's first row above it, or the first Private place): one pass over the places' paths, then a
// walk up per agent row, whatever the number of the agent's rows.

import type { PartyKey, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Offering } from "./access-rules.ts";
import type { WorkspaceLine } from "./caches.ts";
import type { ListReads } from "./list-rows.ts";
import type { Role } from "./rungs.ts";
import { NO_PARENT } from "./tables.ts";

/** An agent's role row as the agents list found it: the workspace's line and its rung. */
export type AgentGrant = { readonly line: WorkspaceLine; readonly role: Role };

/**
 * The agents of `grants` (each agent's role rows on the caller's places' paths and below them, by party key) that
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
	for (const [key, rows] of grants) if (agentOffered(r, rows, counts, present)) offered.add(key);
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

/**
 * Whether one agent's rows `rows` offer it (see the file's head): each row's places less those its nearer rows decide
 * (`nearer`), then each row asked in turn.
 */
function agentOffered(
	r: ListReads,
	rows: readonly AgentGrant[],
	{ all, open }: Counts,
	present: (workspace: WorkspaceId) => boolean,
): boolean {
	const decidedBelow = nearer(r, rows, open);
	for (const { line, role } of rows) {
		if (role === "none") continue;
		const at = line.workspace;
		if (role === "admin") {
			if ((all.get(at) ?? 0) > 0 || present(at)) return true;
			continue;
		}
		// The agent's own row decides at its workspace: present there wherever the caller is.
		if (present(at) || (open.get(at) ?? 0) - (decidedBelow.get(at) ?? 0) > 0) return true;
	}
	return false;
}

/**
 * For each of `rows`' workspaces, how many of the places it reaches (`open`) a nearer row of the same agent decides
 * instead: each row walks up its own path to the agent's first row above it (the one it is nearer to), stopping at a
 * Private place (no row above it reaches what is below), and adds its own `open` there.
 */
function nearer(
	r: ListReads,
	rows: readonly AgentGrant[],
	open: ReadonlyMap<WorkspaceId, number>,
): Map<WorkspaceId, number> {
	const at = new Set(rows.map(({ line }) => line.workspace));
	const decided = new Map<WorkspaceId, number>();
	for (const { line } of rows) {
		const own = open.get(line.workspace) ?? 0;
		if (own === 0) continue;
		for (let step: WorkspaceLine | undefined = line; step !== undefined && !step.private; ) {
			step = parentOf(r, step);
			if (step === undefined || !at.has(step.workspace)) continue;
			decided.set(step.workspace, (decided.get(step.workspace) ?? 0) + own);
			break;
		}
	}
	return decided;
}

/** `line`'s parent's line (`undefined` at Pi). */
function parentOf(r: ListReads, line: WorkspaceLine): WorkspaceLine | undefined {
	return line.parent === NO_PARENT ? undefined : r.c.workspaces.get({ workspace: line.parent });
}
