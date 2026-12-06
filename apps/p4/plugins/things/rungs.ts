// Rungs and plugin roles (target §11): the four rungs a role row gives, in order (Viewer < Participant < Editor <
// Admin), `none` for a row that removes its party, and a plugin role, an extra on a row that only kinds naming it in a
// tick's `atLeast` read. A tick's `atLeast` (a rung, or a list of rungs and plugin roles, each "that role and above")
// is kept in one normal form, its reach: the lowest rung that has the tick and the plugin roles that also give it.
// Data only: kinds' contract files import it, on every host.

import { arr, type MessageData, obj, oneOf, type Static, str } from "@earendil-works/p4/v1";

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
/** Editor: makes, links, renames, hides and configures. */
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

/** Who has a tick, as a kind declares it: the lowest rung, or a list whose entries each mean "that role and above". */
export type AtLeast = Rung | readonly (Rung | PluginRole)[];

/** A tick's `atLeast` in its normal form: its lowest rung (Admin's when it names none) and the plugin roles giving it. */
export const Reach = obj({ rung: Rung, roles: arr(str()) });

/** A tick's reach (see `Reach`). */
export type Reach = Static<typeof Reach>;

/** The reach of a tick declared without `atLeast`: Admin's. */
export const ADMIN_REACH: Reach = { rung: admin, roles: [] };

/** Makes a plugin role named `name` (`<plugin>.<short>`, made by `plugin(...).role`). */
export function pluginRole<const N extends string>(name: N, label: MessageData): PluginRole<N> {
	return { kind: "plugin-role", name, label };
}

/**
 * The reach of `atLeast` (`undefined`: Admin's): the lowest of its rungs, Admin's when it names only plugin roles,
 * and the names of its plugin roles. Throws for an entry that is no rung (`what` names the tick): JavaScript callers
 * reach this declaration policy.
 */
export function reachOf(atLeast: AtLeast | undefined, what: string): Reach {
	if (atLeast === undefined) return ADMIN_REACH;
	const entries = typeof atLeast === "string" ? [atLeast] : atLeast;
	let rung: Rung = admin;
	const roles: string[] = [];
	for (const entry of entries) {
		if (typeof entry !== "string") {
			roles.push(entry.name);
			continue;
		}
		if (!RUNGS.includes(entry)) throw new Error(`${what}: atLeast names ${JSON.stringify(entry)}, no rung`);
		if (rankOf(entry) < rankOf(rung)) rung = entry;
	}
	return { rung, roles };
}

/** Whether `rung` reaches `of`: it is `of` or above. */
export function reaches(rung: Rung, of: Rung): boolean {
	return rankOf(rung) >= rankOf(of);
}

/** The position of `rung` in `RUNGS`, Viewer's 0. */
function rankOf(rung: Rung): number {
	return RUNGS.indexOf(rung);
}
