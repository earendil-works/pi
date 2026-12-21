// The rules of access without state (target §8, §11): what a workspace has available and what a role on a thing gives.
// The World and a write's check compute with these and nothing else. Whom something is available to is a role, never a
// list of parties: what a workspace has available is the same for everyone.

import type { ItemKey, KindName, Static, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Answer as AnswerSchema } from "./contract.server.ts";
import { thingItemKey } from "./contract.ts";
import type { RoleAnswer } from "./role-at.ts";
import { type Audience, type RungTable, ticksAt } from "./rung-table.ts";
import type { PartyRungs } from "./rungs.ts";

/** What is written about one workspace that decides what it has available (its line, its things, its switches). */
export type WorkspaceEntries = {
	readonly workspace: WorkspaceId;
	/** Its workspace kind (its line's). */
	readonly kind: KindName;
	/** The workspace above (`""`: none, the root). */
	readonly parent: WorkspaceId;
	/** Whether things from above show here by default. */
	readonly showsThings: boolean;
	/** The things living here, each with its kind. */
	readonly things: ReadonlyMap<ThingId, KindName>;
	/** By item key: whether that thing from above is shown here. */
	readonly switches: ReadonlyMap<ItemKey, boolean>;
};

/** A thing available in a workspace: its kind and its place (the workspace it lives in, here or above). */
export type ThingHere = { readonly kind: KindName; readonly at: WorkspaceId };

/**
 * What a workspace has available, for everyone (target §8): the things living there or coming down to it, and the
 * workspace itself (`own`: none above the root and for a workspace that is gone).
 */
export type WorkspaceAccess = {
	readonly things: ReadonlyMap<ThingId, ThingHere>;
	readonly own: WorkspaceId | undefined;
};

/** What the rules need of the kinds, as their plugins registered them (or as recorded, for one no plugin registers). */
export type KindsLookup = {
	/** The kind's rung table (an empty one for a kind nobody declares: its things answer nobody). */
	tableOf(kind: KindName): RungTable;
	/** Its contract's version (0 for a kind no plugin registers). */
	versionOf(kind: KindName): number;
	/** Whether a nearer thing of the kind overrides those above (`false` for a kind nobody declares). */
	overrides(kind: KindName): boolean;
	/** The interface it implements as registered now (`""`: none, or a kind no plugin registers; target §7). */
	interfaceOf(kind: KindName): KindName;
	/**
	 * The seeded thing a lock binds on the kind, requested or in force (`undefined`: no lock, or its seed not bound
	 * yet): it comes down from Pi through every hide and quiet place.
	 */
	lockedSeed(kind: KindName): ThingId | undefined;
	/**
	 * The rung per party kind the kind asks at a place to hide, show, move or remove one of its things there
	 * (`undefined`: none): a quiet place hides none of them, only their own switch does.
	 */
	placeAtLeast(kind: KindName): PartyRungs | undefined;
};

/**
 * What a caller gets for one thing they are let in on (`Answer` of `contract.server.ts`, its schema): its ticks, sorted
 * (at least one, but on a workspace's own: presence lets in there), the thing's kind and the version of its contract
 * they were read at, how far above it lives (0: here), its name, and only on a workspace's own the workspaces above it
 * the caller is present in, nearest first (things-decisions 96), and what they may make there.
 */
export type Answer = Static<typeof AnswerSchema>;

/** What the workspace above the root has available: nothing. */
export const ABOVE_THE_ROOT: WorkspaceAccess = { things: new Map(), own: undefined };

/**
 * What a workspace that does not exist, or one below a workspace that is gone (a removal under way), has available:
 * nothing (its own entries count for nothing once its line above is cut).
 */
export const GONE: WorkspaceAccess = { things: new Map(), own: undefined };

/**
 * What a workspace has available (target §8, "Things come down"): from above, what is shown here (the switch for it,
 * else the default); then the things living here. One of an `override` kind hidden here makes the place quiet for
 * that kind: every one of it from above is hidden here as in a quiet place, but one shown here by its own switch
 * (none falling back to one further up). A locked kind's seeded thing comes down everywhere: no switch and no quiet
 * place hides it, and hiding it makes no kind quiet. A kind asking a rung at the place (`placeAtLeast`) is hidden by
 * its own switch alone, never by a quiet place: Disable here on it is the rung's. A map from above is shared, so it is
 * copied, never changed.
 */
export function accessHere(
	above: WorkspaceAccess,
	own: WorkspaceEntries,
	kinds: Pick<KindsLookup, "overrides" | "lockedSeed" | "placeAtLeast">,
): WorkspaceAccess {
	if (above === GONE) return GONE;
	if (own.showsThings && own.things.size === 0 && own.switches.size === 0) {
		return { things: above.things, own: own.workspace };
	}
	const quiet = quietKinds(above, own, kinds);
	const here = new Map<ThingId, ThingHere>();
	for (const [thing, given] of above.things) {
		const shownByDefault =
			(own.showsThings || kinds.placeAtLeast(given.kind) !== undefined) && !quiet?.has(given.kind);
		if (kinds.lockedSeed(given.kind) === thing || (own.switches.get(thingItemKey(thing)) ?? shownByDefault))
			here.set(thing, given);
	}
	for (const [thing, kind] of own.things) here.set(thing, { kind, at: own.workspace });
	return { things: here, own: own.workspace };
}

/**
 * The `override` kinds quiet at a workspace: those of the things from above its switches hide (`undefined`: no switch
 * hides anything). Read only where a switch hides something: one more pass over what comes down, a keyed read each.
 */
function quietKinds(
	above: WorkspaceAccess,
	own: WorkspaceEntries,
	kinds: Pick<KindsLookup, "overrides" | "lockedSeed" | "placeAtLeast">,
): ReadonlySet<KindName> | undefined {
	if (!hidesAny(own.switches)) return undefined;
	const quiet = new Set<KindName>();
	for (const [thing, given] of above.things) {
		if (own.switches.get(thingItemKey(thing)) !== false || !kinds.overrides(given.kind)) continue;
		// A locked kind's seed hidden by an old switch still comes down: it quiets nothing.
		if (kinds.lockedSeed(given.kind) !== thing) quiet.add(given.kind);
	}
	return quiet;
}

/** Whether any of a workspace's switches hides its thing. */
function hidesAny(switches: ReadonlyMap<ItemKey, boolean>): boolean {
	for (const shown of switches.values()) if (!shown) return true;
	return false;
}

/**
 * The ticks role `role` gives a party of `audience` on a thing of a kind with rung table `table` (its plugin roles
 * adding theirs), sorted; none for `none`.
 */
export function ticksOfRole(table: RungTable, role: RoleAnswer, audience: Audience): string[] {
	return role.role === "none" ? [] : [...ticksAt(table, role.role, audience, role.extras)].sort();
}

/**
 * The ticks a party of `audience` gets on a thing of a kind with rung table `table` opened through a place below the
 * place it lives in, sorted: those its role on the thing (`role`, rule (c): capped at Participant from there) gives,
 * and the `here` ticks its role at that place (`through`, uncapped) gives. None when `role` is `none` (a None on the
 * thing, or no presence at that place): nothing comes through a place for a party taken out.
 */
export function ticksThrough(table: RungTable, role: RoleAnswer, through: RoleAnswer, audience: Audience): string[] {
	const ticks = ticksOfRole(table, role, audience);
	if (role.role === "none" || through.role === "none") return ticks;
	const here = table.here[audience][through.role];
	if (here.size === 0) return ticks;
	const all = new Set(ticks);
	for (const tick of here) all.add(tick);
	return all.size === ticks.length ? ticks : [...all].sort();
}

/**
 * The answer for a thing of kind `kind` (`ticks` its caller's, sorted), living `depth` workspaces above, named `name`:
 * `undefined` when the ticks let nobody in (things-decisions 146: at least one tick lets in).
 */
export function thingAnswerOf(
	kind: KindName,
	ticks: string[],
	depth: number,
	name: string,
	kinds: KindsLookup,
): Answer | undefined {
	if (ticks.length === 0) return undefined;
	return { kind, version: kinds.versionOf(kind), ticks, depth, name, implements: kinds.interfaceOf(kind) };
}

/** Whether two answers say the same, field by field. */
export function sameAnswer(a: Answer | undefined, b: Answer | undefined): boolean {
	if (a === b) return true;
	if (a === undefined || b === undefined) return false;
	return (
		a.kind === b.kind &&
		a.version === b.version &&
		a.depth === b.depth &&
		a.name === b.name &&
		a.implements === b.implements &&
		sameNames(a.ticks, b.ticks) &&
		sameOptional(a.above, b.above) &&
		sameOptional(a.makes, b.makes)
	);
}

/** Whether two optional lists of names are the same (both absent, or the same names in order). */
function sameOptional(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return sameNames(a, b);
}

/** Whether two sorted lists of names are the same, name by name. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, i) => name === b[i]);
}
