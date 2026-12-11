// What Share offers its reader (target §11, §18), as hooks: the `Workspace` reference's Share (Admin) where the reader
// may change roles here, and the plugin roles a role menu offers under "More roles". A workspace's roles change with
// Share there; a thing's where the World says the reader may share it (its row's `shares`: Share here and Admin on the
// thing as seen from here, the rule the write checks), so nothing is offered that the write then refuses. Plugin roles
// are those the kinds here name in a tick (a thing's Share: its kind's), for people and for a session's agents apart,
// each with its label from the kind's data (`KindView.roles`).

import type { KindName, RoleValue, ThingId, WithTicks, WorkspaceId } from "@earendil-works/p4/v1";
import { withTicks } from "@earendil-works/p4/v1";
import { useHeld, useLocate, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { NO_KIND } from "./contract.ts";
import { covers } from "./declaration.ts";
import { type KindView, ThingKindsView } from "./kinds-view.ts";
import { ManagedThingsList } from "./lists.ts";
import type { Audience } from "./rung-table.ts";
import { useThingHold } from "./thing-page.ts";
import type { Workspace } from "./workspace.ts";

/** The reference's methods Share holders call (setRole, unsetRole, setPrivate, invite, revokeInvite, makeGroup). */
export type ShareTicks = WithTicks<typeof Workspace, ["share"]>;

/**
 * `workspace`'s Share where the reader may change roles of `thing` there (of the workspace itself when `thing` is
 * undefined): Share at `workspace`, and for a thing its row's `shares`; else `undefined`.
 */
export function useShareTicks(workspace: WorkspaceId, thing: ThingId | undefined): ShareTicks | undefined {
	const held = useWorkspace(workspace);
	const here = withTicks(held.kind === "ready" ? held.ref : undefined, "share");
	const located = useLocate(thing === undefined ? undefined : { workspace, thing });
	if (here === undefined || thing === undefined) return here;
	if (located.kind !== "ready" || located.placement === "people" || located.placement === "workspace")
		return undefined;
	return located.row.shares ? here : undefined;
}

/** The plugin roles "More roles" offers, for people's rows and for a session's agents' rows. */
export type PluginRoles = Readonly<Record<Audience, readonly RoleValue[]>>;

/**
 * The plugin roles "More roles" offers at `at.workspace`: those the kinds of the things there and from above name in a
 * tick for each audience (`at.kind`: that one kind's, a thing's Share, holding no list), each once, by name. `at`
 * undefined: none asked (a reader with no menu and no row naming a plugin role holds nothing for them).
 */
export function usePluginRoles(
	at: { readonly workspace: WorkspaceId; readonly kind: KindName | undefined } | undefined,
): PluginRoles {
	const kinds = useWatch(useHeld(ThingKindsView, at === undefined ? undefined : {})?.kinds);
	// The management listing (a place's Share): a thing the reader manages without being let in on has its roles too.
	const listed = useThingHold(
		ManagedThingsList,
		at === undefined || at.kind !== undefined ? undefined : { workspace: at.workspace, kind: NO_KIND, from: "" },
		LIST,
	);
	const rows = useWatch(listed.kind === "ready" ? listed.ref.list : undefined)?.rows;
	const kind = at?.kind;
	return useMemo(() => {
		if (kinds === undefined) return NO_ROLES;
		const names = kind !== undefined ? [kind] : rows === undefined ? [] : new Set(rows.map((row) => row.kind));
		const of = (audience: Audience) => {
			const roles = new Map<string, RoleValue>();
			for (const name of names) for (const role of rolesOf(kinds[name], audience)) roles.set(role.name, role);
			return [...roles.values()].sort((a, b) => a.name.localeCompare(b.name));
		};
		return { people: of("people"), agents: of("agents") };
	}, [kinds, rows, kind]);
}

/** The plugin roles `audience`'s ticks of `kind` name, with their labels (none for a kind not known). */
function rolesOf(kind: KindView | undefined, audience: Audience): readonly RoleValue[] {
	if (kind === undefined) return [];
	const named = new Set(
		kind.ticks.filter((tick) => covers(tick.for, audience)).flatMap((tick) => tick.atLeast[audience].roles),
	);
	return kind.roles.filter((role) => named.has(role.name));
}

/** The management listing's hold names its list: the first answer carries it. */
const LIST = { follow: ["list"] } as const;

/** No plugin roles: one shared empty answer. */
const NO_ROLES: PluginRoles = { people: [], agents: [] };
