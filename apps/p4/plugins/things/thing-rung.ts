// A thing's role for a caller (target §11, "A thing from above"; rule (c)): the one place it is computed. A thing living
// at L, opened through X:
//   X = L:        roleAt(L)
//   X below L:    thingNone ? none : roleAt(X) = none ? none : max(min(roleAt(X), Participant), roleAt(L))
// A row on the thing itself counts on the roleAt(L) side, as the first step of the walk up from L (an invite to one
// thing isn't capped by where it is opened). A None the thing's own rows decide for the caller (`thingNone`: an own
// None row on it, or a group's None there with nothing else of theirs deciding) takes them out from every side, as a
// None row at a place does at and below it; an Admin row from above still passes it (Mario, 2026-12-07). Rows below a thing's place let a party use and change it, never configure
// it; without presence at X nothing comes through X. Pure: the World passes the two answers of `roleAt`.

import { NO_ROLE, type RoleAnswer, type WalkStep } from "./role-at.ts";
import { higherRole, lowerRole, participant } from "./rungs.ts";

/** Where a thing is opened from: its own place, or a place below it with the caller's answer there. */
export type OpenedThrough = { readonly kind: "home" } | { readonly kind: "below"; readonly through: RoleAnswer };

/**
 * The walk for the thing's own side: the thing (its own rows, never Private) as the first step below its place, then
 * `placeWalk`, the walk from its place up to Pi.
 */
export function homeWalkOf(thing: string, placeWalk: readonly WalkStep[]): readonly WalkStep[] {
	return [{ at: thing, private: false }, ...placeWalk];
}

/**
 * The caller's role on a thing: `home` is their answer on the thing's own side (`roleAt` over `homeWalkOf`), opened as
 * `opened` says; `noneOnThing` whether the thing's own rows hold a None of the caller's parties. Through a place below,
 * the plugin roles are the home side's only (they give ticks beyond the cap).
 */
export function thingRole(home: RoleAnswer, opened: OpenedThrough, noneOnThing: boolean): RoleAnswer {
	if (opened.kind === "home") return home;
	// A None decided on the thing's own side (its row there, nothing of the caller's passing it): none from every side.
	if (noneOnThing && home.role === "none") return NO_ROLE;
	const { through } = opened;
	if (through.role === "none") return NO_ROLE;
	const capped = lowerRole(through.role, participant);
	const role = higherRole(home.role, capped);
	if (role === home.role) return home;
	return { role, extras: home.extras, decided: through.decided };
}
