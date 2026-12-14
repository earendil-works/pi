// The plugin roles a place offers (target §11, §18; Share's "More roles", `Workspace.roles`, `setRole`'s check): those
// the kinds of the things living there or coming down name in a tick, for people and for a session's agents apart,
// each once, by name, with its label from the kind (`KindInfo.roles`); a thing's Share offers its own kind's alone.
// One rule for the page's menu and the write that checks what it sends.

import { arr, type KindName, obj, type Static } from "@earendil-works/p4/v1";
import { covers } from "./declaration.ts";
import { type KindInfo, tickFor } from "./kind.ts";
import type { Audience } from "./rung-table.ts";
import { RoleValue } from "./rungs.ts";

/** The plugin roles offered, for people and for a session's agents (`Workspace.roles`). */
export const OfferedRoles = obj({ people: arr(RoleValue), agents: arr(RoleValue) });

/** The plugin roles offered (see `OfferedRoles`). */
export type OfferedRoles = Static<typeof OfferedRoles>;

/** None offered. */
export const NO_ROLES: OfferedRoles = { people: [], agents: [] };

/**
 * The plugin roles the kinds `kinds` name in a tick, for each audience, each once, by name (a kind `info` doesn't know
 * offers none: no plugin registers it now).
 */
export function offeredRoles(kinds: Iterable<KindName>, info: (kind: KindName) => KindInfo | undefined): OfferedRoles {
	const people = new Map<string, RoleValue>();
	const agents = new Map<string, RoleValue>();
	for (const kind of kinds) {
		const known = info(kind);
		if (known === undefined) continue;
		for (const role of rolesOf(known, "people")) people.set(role.name, role);
		for (const role of rolesOf(known, "agents")) agents.set(role.name, role);
	}
	if (people.size === 0 && agents.size === 0) return NO_ROLES;
	return { people: byName(people), agents: byName(agents) };
}

/** The plugin roles `audience`'s ticks of kind `info` name, with their labels. */
function rolesOf(info: KindInfo, audience: Audience): RoleValue[] {
	const named = new Set<string>();
	for (const [tick, reach] of Object.entries(info.atLeast)) {
		const given = tickFor(info, tick);
		if (given !== undefined && covers(given, audience)) for (const role of reach[audience].roles) named.add(role);
	}
	return info.roles.filter((role) => named.has(role.name));
}

/** `roles`' values by name. */
function byName(roles: ReadonlyMap<string, RoleValue>): RoleValue[] {
	return [...roles.values()].sort((a, b) => a.name.localeCompare(b.name));
}
