// Who wins (target §11, "Who wins"): a party's rung at a place from the role rows and elevations on the walk up to Pi.
// One pure function the World and a write's check both call. No state: rows are keyed reads of the World's caches. An
// elevation (target §11, "Elevations") counts as an Admin row at its place in the Admin pass only: it passes None and
// Private and gives no plugin role, and the role row beside it is read as it is.

import { higherRole, type Role } from "./rungs.ts";

/** One step of a walk: a place (or a thing, as the first step) and whether rows from above stop there. */
export type WalkStep = { readonly at: string; readonly private: boolean };

/** A role row as the rule reads it: its role and its plugin roles. */
export type RoleRowView = { readonly role: Role; readonly extras: readonly string[] };

/**
 * What a walk reads at a step `at` for a party's key: its role row there (`row`), and whether a live elevation of it
 * stands there (`elevated`: the Admin pass reads it as an Admin row).
 */
export type WalkRows = {
	row(at: string, partyKey: string): RoleRowView | undefined;
	elevated(at: string, partyKey: string): boolean;
};

/** Whom a caller counts as: their own party (a person's, or a session's agents') and their groups' party keys. */
export type CallerParties = { readonly own: string; readonly groups: readonly string[] };

/** Where the row that decided sits: its place or thing and its party's key. */
export type DecidingRow = { readonly at: string; readonly partyKey: string };

/**
 * A caller's role at a walk's start: the rung (or `none`: not present), the plugin roles that add to it, and the row
 * that decided (`null` for none).
 */
export type RoleAnswer = {
	readonly role: Role;
	readonly extras: readonly string[];
	readonly decided: DecidingRow | null;
};

/** The answer for a caller with no role: not present. */
export const NO_ROLE: RoleAnswer = { role: "none", extras: [], decided: null };

/**
 * `parties`' role at `walk[0]` (`walk` from there up to Pi), reading each step through `rows` (target §11's algorithm
 * and its ten-row table).
 */
export function roleAt(parties: CallerParties, walk: readonly WalkStep[], rows: WalkRows): RoleAnswer {
	const keys = [parties.own, ...parties.groups];
	const admin = adminOnWalk(keys, walk, rows);
	if (admin !== null) return admin;
	const reach = reachOf(walk);
	const own = nearestRow(parties.own, walk, reach, rows);
	if (own !== null && own.row.role === "none") return NO_ROLE;
	const group = nearestGroups(parties.groups, walk, own === null ? reach : own.index, rows);
	if (group === null) return own === null ? NO_ROLE : answerOf(own.row, own.at, parties.own);
	if (own === null) return group;
	// A nearer group row only raises; the plugin roles of both rows add up.
	const extras = union(own.row.extras, group.extras);
	if (higherRole(own.row.role, group.role) === own.row.role) {
		return { ...answerOf(own.row, own.at, parties.own), extras };
	}
	return { ...group, extras };
}

/** A row found on a walk: the row, its step's index and place. */
type Found = { readonly row: RoleRowView; readonly index: number; readonly at: string };

/**
 * The nearest Admin row or elevation of `keys` anywhere on `walk` (it passes None and Private), as an answer; else
 * `null`.
 */
function adminOnWalk(keys: readonly string[], walk: readonly WalkStep[], rows: WalkRows): RoleAnswer | null {
	for (const { at } of walk) {
		for (const key of keys) {
			if (rows.row(at, key)?.role === "admin" || rows.elevated(at, key))
				return { role: "admin", extras: [], decided: { at, partyKey: key } };
		}
	}
	return null;
}

/** How many steps of `walk` count for rows other than Admin's: up to and including its first Private place. */
function reachOf(walk: readonly WalkStep[]): number {
	const stop = walk.findIndex((step) => step.private);
	return stop === -1 ? walk.length : stop + 1;
}

/** `key`'s nearest row within the first `reach` steps of `walk`, or `null`. */
function nearestRow(key: string, walk: readonly WalkStep[], reach: number, rows: WalkRows): Found | null {
	for (let index = 0; index < reach; index++) {
		const row = rows.row(walk[index]!.at, key);
		if (row !== undefined) return { row, index, at: walk[index]!.at };
	}
	return null;
}

/**
 * The groups' answer from the steps before `before` (nearer than the caller's own row, or the reach without one): each
 * group's nearest row there (a None ends that group), then of those the nearest place's highest row; `null` for none.
 */
function nearestGroups(
	groups: readonly string[],
	walk: readonly WalkStep[],
	before: number,
	rows: WalkRows,
): RoleAnswer | null {
	let best: { readonly found: Found; readonly key: string } | null = null;
	let extras: readonly string[] = [];
	for (const key of groups) {
		const found = nearestRow(key, walk, before, rows);
		if (found === null || found.row.role === "none") continue;
		if (best === null || found.index < best.found.index) {
			best = { found, key };
			extras = found.row.extras;
		} else if (found.index === best.found.index) {
			extras = union(extras, found.row.extras);
			if (higherRole(found.row.role, best.found.row.role) !== best.found.row.role) best = { found, key };
		}
	}
	if (best === null) return null;
	return { role: best.found.row.role, extras, decided: { at: best.found.at, partyKey: best.key } };
}

/** `row`, at `at` for `partyKey`, as the answer. */
function answerOf(row: RoleRowView, at: string, partyKey: string): RoleAnswer {
	return { role: row.role, extras: row.extras, decided: { at, partyKey } };
}

/** The plugin roles of `a` and `b`, each once. */
function union(a: readonly string[], b: readonly string[]): readonly string[] {
	if (b.length === 0) return a;
	if (a.length === 0) return b;
	return [...new Set([...a, ...b])];
}
