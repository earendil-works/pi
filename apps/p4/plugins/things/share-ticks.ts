// What Share offers its reader (target §11, §18), as hooks: the `Workspace` reference's Share (Admin) where the reader
// may change roles here, and the plugin roles a role menu offers under "More roles". A workspace's roles change with
// Share there; a thing's where the World says the reader may share it (its row's `shares`: Share here and Admin on the
// thing as seen from here, the rule the write checks), so nothing is offered that the write then refuses. Plugin roles
// are the server's for a place (`Workspace.roles`, the rule `setRole` checks), a thing's Share its kind's, for people
// and for a session's agents apart, each with its label from the kind's data (`KindView.roles`).

import type { KindName, RoleValue, WorkspaceId } from "@earendil-works/p4/v1";
import { type Audience, covers, type KindView, ThingKindsView, type Workspace } from "@earendil-works/p4/v1";
import { type Access, useHeld, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";

/**
 * The reference's members Share gives its holders: the plugin roles offered (`roles`) and the methods they call
 * (setRole, unsetRole, setPrivate, invite, revokeInvite, makeGroup, removeGroup).
 */
export type ShareTicks = Access<typeof Workspace, "share">;

/**
 * `workspace`'s Share where the reader may change roles there: Share at `workspace`, and for a thing its located row's
 * `shares` (`shares`: true for the workspace itself); else `undefined`.
 */
export function useShareTicks(workspace: WorkspaceId, shares: boolean): ShareTicks | undefined {
	const held = useWorkspace(workspace, NO_READ);
	const here = held.kind === "ready" ? held.held.can.share : undefined;
	return shares ? here : undefined;
}

/** The plugin roles "More roles" offers, for people's rows and for a session's agents' rows. */
export type PluginRoles = Readonly<Record<Audience, readonly RoleValue[]>>;

/**
 * The plugin roles "More roles" offers at `at.workspace`: the server's (`Workspace.roles`, given with `share`: the kinds
 * of the things there and from above, the rule `setRole` checks); on a thing (`at.kind`, a thing's Share) that one
 * kind's (`ThingKindsView`'s). A reader without Share gets every kind's roles, for their rows' labels alone (no menu).
 * `at` undefined: none asked (a reader with no menu and no row naming a plugin role holds nothing for them).
 */
export function usePluginRoles(
	at: { readonly workspace: WorkspaceId; readonly kind: KindName | undefined } | undefined,
	share: ShareTicks | undefined,
): PluginRoles {
	const offered = useWatch(at !== undefined && at.kind === undefined ? share?.roles : undefined);
	const view = useHeld(ThingKindsView, at === undefined || offered !== undefined ? undefined : {}, KINDS);
	const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
	const kind = at?.kind;
	return useMemo(() => {
		if (offered !== undefined) return offered;
		if (kinds === undefined) return NO_ROLES;
		const names = kind !== undefined ? [kind] : Object.keys(kinds);
		const of = (audience: Audience) => {
			const roles = new Map<string, RoleValue>();
			for (const name of names) for (const role of rolesOf(kinds[name], audience)) roles.set(role.name, role);
			return [...roles.values()].sort((a, b) => a.name.localeCompare(b.name));
		};
		return { people: of("people"), agents: of("agents") };
	}, [offered, kinds, kind]);
}

/** The plugin roles `audience`'s ticks of `kind` name, with their labels (none for a kind not known). */
function rolesOf(kind: KindView | undefined, audience: Audience): readonly RoleValue[] {
	if (kind === undefined) return [];
	const named = new Set(
		kind.ticks.filter((tick) => covers(tick.for, audience)).flatMap((tick) => tick.atLeast[audience].roles),
	);
	return kind.roles.filter((role) => named.has(role.name));
}

/** What the roles read of the kinds' data. */
const KINDS = ["kinds"] as const;

/** A hold reading no member. */
const NO_READ = [] as const;

/** No plugin roles: one shared empty answer. */
const NO_ROLES: PluginRoles = { people: [], agents: [] };
