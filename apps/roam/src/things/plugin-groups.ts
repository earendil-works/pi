// Syncs externally managed groups into the ordinary group and membership tables, without owning any role grants.

import {
	and,
	eq,
	type GroupId,
	inArray,
	invalid,
	type ManagedByKey,
	not,
	type PersonId,
	prefix,
	query,
	type Static,
	type ThingOrWorkspaceId,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import type { GroupLine, Reads } from "./caches.ts";
import type { Cleanup } from "./cleanup.ts";
import type { PluginGroupSnapshot, PluginGroupSource, PluginRosterScope } from "./contract.server.ts";
import {
	GROUP_ROSTER_PREFIX,
	groupRosterPlugin,
	managedByKey,
	type Party,
	sourceKey,
	THINGS_PLUGIN,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { GroupMembers, Groups } from "./people.ts";
import { enrolledIn } from "./plugin-people.ts";
import { roleKey } from "./role-rows.ts";
import type { Role } from "./rungs.ts";
import type { Changes, Tables } from "./tables.ts";

// Every roster's membership key starts with it: the things layer's named sources `synced-groups/…`.
const MEMBERS = sourceKey({ kind: "plugin", plugin: THINGS_PLUGIN, name: GROUP_ROSTER_PREFIX });

/** Keeps memberships only for connected sources. On startup no persisted membership has been reverified. */
export function suspendPluginGroups(
	tx: Tx,
	t: Pick<Tables, "groupMembers">,
	active: Iterable<PluginGroupSource>,
): void {
	const keys = Array.from(active, ({ source }) => sourceKey(pluginGroupManager(source)));
	tx.deleteWhere(t.groupMembers, (m) => and(prefix(m.sourceKey, MEMBERS), not(inArray(m.sourceKey, keys))));
}

/** A saved roster group whose source has not finished syncing since it connected. Other groups need no verification. */
export function unverifiedRosterGroup(
	{ managedBy, managedByKey }: Pick<GroupLine, "managedBy" | "managedByKey">,
	verified: (key: ManagedByKey) => boolean,
): boolean {
	return groupRosterPlugin(managedBy) !== undefined && !verified(managedByKey);
}

/** Refuses a fresh grant to an inactive roster group, but allows edits to grants and blocks on inheritance. */
export function rosterGrantRefusal(
	reads: Pick<Reads, "groups" | "roles">,
	{ at, party, role }: { readonly at: ThingOrWorkspaceId; readonly party: Party; readonly role: Role },
	verified: (key: ManagedByKey) => boolean,
): void {
	if (party.kind !== "group" || role === "none") return;
	const group = reads.groups.get({ group: party.group });
	if (group === undefined || !unverifiedRosterGroup(group, verified)) return;
	const existing = reads.roles.get(roleKey(at, party));
	// A None row is a block, not a grant. Promoting it would give new access.
	if (existing === undefined || existing.role === "none")
		throw invalid("args", "things: the roster group is not offered for new access", {
			message: messages.message("groupNotOffered"),
		});
}

/** Reconciles a verified scope snapshot, retiring groups the source confirms are gone. */
export async function syncPluginGroups(
	tx: Tx,
	changes: Changes,
	t: Pick<Tables, "groups" | "groupMembers" | "enrollments">,
	cleanup: Cleanup,
	{ source, groups }: Static<typeof PluginGroupSnapshot>,
): Promise<null> {
	const manager = pluginGroupManager(source);
	const key = sourceKey(manager);
	const personOf = await enrolledIn(tx, t, source);
	const managed = managedByKey(manager);
	const existing = new Map<GroupId, string>();
	for await (const { group, name } of tx.rows(
		t.groups,
		query(Groups).where((g) => eq(g.managedByKey, managed)),
	)) {
		existing.set(group, name);
	}
	const wanted = new Map<GroupId, Set<PersonId>>();
	for (const { subject, name, members } of groups) {
		// These keys occupy a separate namespace from locally made groups and survive a provider's renames.
		const group = `${manager.name}/${encodeURIComponent(subject)}` as GroupId;
		const previous = existing.get(group);
		if (previous === undefined) tx.put(t.groups, { group, name, managedBy: manager, managedByKey: managed });
		else if (name !== previous) tx.update(t.groups, { group }, { name });
		const desired = new Set<PersonId>();
		for (const subject of members) {
			const person = personOf.get(subject);
			if (person !== undefined) desired.add(person);
		}
		wanted.set(group, desired);
	}
	for await (const { group, person } of tx.rows(
		t.groupMembers,
		query(GroupMembers).where((m) => eq(m.sourceKey, key)),
	)) {
		const desired = wanted.get(group);
		// A deleted group's cleanup takes its rows in bulk, including rows from any other source.
		if (desired !== undefined && !desired.delete(person))
			tx.delete(t.groupMembers, { group, person, sourceKey: key });
	}
	for (const group of existing.keys()) {
		if (!wanted.has(group)) await cleanup.removeGroup(tx, changes, group);
	}
	for (const [group, members] of wanted) {
		for (const person of members)
			tx.put(t.groupMembers, { group, person, source: manager, sourceKey: key, byKey: key });
	}
	return null;
}

/**
 * A stable manager and membership source, scoped by plugin, provider deployment and roster: the things layer's named
 * source `synced-groups/<plugin>/<provider>/<scope>` (each part URI-encoded), which syncs the plugin's roster.
 */
export function pluginGroupManager({ plugin, provider, scope }: PluginRosterScope) {
	return {
		kind: "plugin",
		plugin: THINGS_PLUGIN,
		name: GROUP_ROSTER_PREFIX + [plugin, provider, scope].map(encodeURIComponent).join("/"),
	} as const;
}
