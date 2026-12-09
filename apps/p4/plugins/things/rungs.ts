// Rungs and plugin roles (target §11): the four rungs a role row gives, in order (Viewer < Participant < Editor <
// Admin), `none` for a row that removes its party, and a plugin role, an extra on a row that only kinds naming it in a
// tick's `atLeast` read. A tick's `atLeast` (a rung, or a list of rungs and plugin roles, each "that role and above";
// for people and agents alike or one each, `{ people, agents }`) is kept in one normal form, its reach: per party kind,
// the lowest rung that has the tick and the plugin roles that also give it. A kind's `make.atLeast` is a rung, or one
// per party kind. Data only: kinds' contract files import it, on every host.

import { arr, type MessageData, MessageSchema, obj, oneOf, type Static, str } from "@earendil-works/p4/v1";

/** The rungs, lowest first. */
export const RUNGS = ["viewer", "participant", "editor", "admin"] as const;

/** A rung (see `RUNGS`). */
export const Rung = oneOf(...RUNGS);

/** A rung (see `RUNGS`). */
export type Rung = Static<typeof Rung>;

/** A row's role: a rung, or `none` (the party removed there and below). */
export const Role = oneOf("none", ...RUNGS);

/** A row's role (see `Role`). */
export type Role = Static<typeof Role>;

/** Viewer: reads, and sees the place, its things and its people. */
export const viewer = "viewer" satisfies Rung;
/** Participant: uses and changes content. */
export const participant = "participant" satisfies Rung;
/** Editor: makes, moves, removes, renames, hides and configures. */
export const editor = "editor" satisfies Rung;
/** Admin: shares; has every tick. */
export const admin = "admin" satisfies Rung;

/** A plugin role (`plugin(...).role(name, { label })`): an extra on a role row, named in its kinds' ticks' `atLeast`. */
export type PluginRole<N extends string = string> = {
	readonly kind: "plugin-role";
	/** `<plugin>.<name>`. */
	readonly name: N;
	readonly label: MessageData;
};

/** Who has a tick, for one party kind: the lowest rung, or a list whose entries each mean "that role and above". */
export type PartyAtLeast = Rung | readonly (Rung | PluginRole)[];

/**
 * Who has a tick, as a kind declares it: one `PartyAtLeast` for people and agents alike, or one each (`{ people,
 * agents }`: a tick that changes what agents may do puts agents higher, so a setup agent (Admin) configures and a
 * session's own agent (Editor) doesn't).
 */
export type AtLeast = PartyAtLeast | { readonly people: PartyAtLeast; readonly agents: PartyAtLeast };

/**
 * A plugin role as data: its name and its label, what Share's "More roles" shows (a kind's `roles`, `KindView`); the
 * reach names roles by name only.
 */
export const RoleValue = obj({ name: str(), label: MessageSchema });

/** A plugin role as data (see `RoleValue`). */
export type RoleValue = Static<typeof RoleValue>;

/** One party kind's reach: its lowest rung (Admin's when it names none) and the plugin roles giving the tick. */
export const PartyReach = obj({ rung: Rung, roles: arr(str()) });

/** One party kind's reach (see `PartyReach`). */
export type PartyReach = Static<typeof PartyReach>;

/** A tick's `atLeast` in its normal form: its reach for people and for a session's agents. */
export const Reach = obj({ people: PartyReach, agents: PartyReach });

/** A tick's reach (see `Reach`). */
export type Reach = Static<typeof Reach>;

/** One party kind's reach of a tick declared without `atLeast`: Admin's. */
const ADMIN_PARTY: PartyReach = { rung: admin, roles: [] };

/** The reach of a tick declared without `atLeast`: Admin's, for people and agents. */
export const ADMIN_REACH: Reach = { people: ADMIN_PARTY, agents: ADMIN_PARTY };

/** A rung per party kind: who may make a kind (`make.atLeast` in its normal form). */
export const PartyRungs = obj({ people: Rung, agents: Rung });

/** A rung per party kind (see `PartyRungs`). */
export type PartyRungs = Static<typeof PartyRungs>;

/** A rung for people and agents alike, or one each, as a kind's `make.atLeast` declares it. */
export type RungAtLeast = Rung | PartyRungs;

/** Makes a plugin role named `name` (`<plugin>.<short>`, made by `plugin(...).role`). */
export function pluginRole<const N extends string>(name: N, label: MessageData): PluginRole<N> {
	return { kind: "plugin-role", name, label };
}

/**
 * The reach of `atLeast` (`undefined`: Admin's), per party kind: the lowest of its rungs, Admin's when it names only
 * plugin roles, and the names of its plugin roles. Throws for an entry that is no rung (`what` names the tick):
 * JavaScript callers reach this declaration policy.
 */
export function reachOf(atLeast: AtLeast | undefined, what: string): Reach {
	if (atLeast === undefined) return ADMIN_REACH;
	if (perParty(atLeast)) {
		return {
			people: partyReachOf(atLeast.people, `${what}.people`),
			agents: partyReachOf(atLeast.agents, `${what}.agents`),
		};
	}
	const both = partyReachOf(atLeast, what);
	return { people: both, agents: both };
}

/**
 * The plugin roles `atLeasts` name (each tick's declared `atLeast`), each once by name, with their labels: what a kind
 * or an interface keeps as its `roles` for pages to name them.
 */
export function rolesOf(atLeasts: Iterable<AtLeast | undefined>): readonly RoleValue[] {
	const roles = new Map<string, RoleValue>();
	for (const atLeast of atLeasts) {
		if (atLeast === undefined) continue;
		for (const form of perParty(atLeast) ? [atLeast.people, atLeast.agents] : [atLeast]) {
			if (typeof form === "string") continue;
			for (const entry of form)
				if (typeof entry !== "string") roles.set(entry.name, { name: entry.name, label: entry.label });
		}
	}
	return [...roles.values()];
}

/** `earlier` and `later` as one list of roles, by name, a later label replacing an earlier one's. */
export function mergedRoles(earlier: readonly RoleValue[], later: readonly RoleValue[]): readonly RoleValue[] {
	if (later.length === 0) return earlier;
	return [...new Map([...earlier, ...later].map((role) => [role.name, role])).values()];
}

/** Whether `atLeast` names one form each for people and agents (an object, neither a rung nor a list). */
function perParty(atLeast: AtLeast): atLeast is { readonly people: PartyAtLeast; readonly agents: PartyAtLeast } {
	return typeof atLeast !== "string" && !Array.isArray(atLeast);
}

/** One party kind's reach of `atLeast` (see `reachOf`). */
function partyReachOf(atLeast: PartyAtLeast, what: string): PartyReach {
	const entries = typeof atLeast === "string" ? [atLeast] : atLeast;
	let rung: Rung = admin;
	const roles: string[] = [];
	for (const entry of entries) {
		if (typeof entry !== "string") {
			roles.push(entry.name);
			continue;
		}
		checkRung(entry, what);
		if (rankOf(entry) < rankOf(rung)) rung = entry;
	}
	return { rung, roles };
}

/** `atLeast` as a rung per party kind (a kind's `make`). Throws for a value that is no rung (`what` names it). */
export function partyRungsOf(atLeast: RungAtLeast, what: string): PartyRungs {
	if (!rungEach(atLeast)) {
		checkRung(atLeast, what);
		return { people: atLeast, agents: atLeast };
	}
	checkRung(atLeast.people, `${what}.people`);
	checkRung(atLeast.agents, `${what}.agents`);
	return { people: atLeast.people, agents: atLeast.agents };
}

/**
 * Whether `atLeast` names a rung each for people and agents (an object, not a word; a list, a tick's form that
 * JavaScript callers may hand a make, counts as a word: `checkRung` refuses it).
 */
function rungEach(atLeast: RungAtLeast): atLeast is PartyRungs {
	return typeof atLeast !== "string" && !Array.isArray(atLeast);
}

/** Throws unless `value` is a rung: declaration policy JavaScript callers reach (`what` names the declaration). */
function checkRung(value: string, what: string): void {
	if (!(RUNGS as readonly string[]).includes(value))
		throw new Error(`${what}: atLeast names ${JSON.stringify(value)}, no rung`);
}

/** Whether two reaches say the same for people and for agents. */
export function sameReach(a: Reach, b: Reach): boolean {
	return samePartyReach(a.people, b.people) && samePartyReach(a.agents, b.agents);
}

/** Whether two party reaches are the same rung and plugin roles. */
export function samePartyReach(a: PartyReach, b: PartyReach): boolean {
	return a.rung === b.rung && a.roles.length === b.roles.length && a.roles.every((role) => b.roles.includes(role));
}

/** Whether `rung` reaches `of`: it is `of` or above. */
export function reaches(rung: Rung, of: Rung): boolean {
	return rankOf(rung) >= rankOf(of);
}

/** The higher of two roles (`none` below every rung). */
export function higherRole(a: Role, b: Role): Role {
	return roleRank(a) >= roleRank(b) ? a : b;
}

/** The lower of two roles (`none` below every rung). */
export function lowerRole(a: Role, b: Role): Role {
	return roleRank(a) <= roleRank(b) ? a : b;
}

/** The position of `role` among the roles: `none` -1, else its rung's. */
function roleRank(role: Role): number {
	return role === "none" ? -1 : rankOf(role);
}

/** The position of `rung` in `RUNGS`, Viewer's 0. */
function rankOf(rung: Rung): number {
	return RUNGS.indexOf(rung);
}
