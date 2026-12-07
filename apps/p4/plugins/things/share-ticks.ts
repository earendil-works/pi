// What Share offers its reader (target §11, §18), as hooks: the `Workspace` reference's Share (Admin) where the reader
// may change roles here, and the plugin roles a role menu offers under "More roles". A workspace's roles change with
// Share there; a thing's with Share where it is seen and where it lives (Admin on it through the place: the server's
// check, D898 addendum 3 (1)), so nothing is offered that the write then refuses. Plugin roles are those the kinds
// here name in a person's tick (a thing's Share: its kind's), each with its label from the tick's reach.

import {
	type KindName,
	type Reference,
	type RoleValue,
	type ThingId,
	type WithTicks,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { useHeld, useLocate, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { NO_KIND } from "./contract.ts";
import { covers } from "./declaration.ts";
import { type KindView, ThingKindsView } from "./kinds-view.ts";
import { ManagedThingsList } from "./lists.ts";
import { useThingHold } from "./thing-page.ts";
import { Workspace } from "./workspace.ts";

/** The reference's methods Share holders call (setRole, unsetRole, setPrivate, invite, revokeInvite, makeGroup). */
export type ShareTicks = WithTicks<typeof Workspace, ["share"]>;

/**
 * `workspace`'s Share where the reader may change roles of `thing` there (of the workspace itself when `thing` is
 * undefined): Share at `workspace`, and for a thing from above Share where it lives too; else `undefined`.
 */
export function useShareTicks(workspace: WorkspaceId, thing: ThingId | undefined): ShareTicks | undefined {
	const held = useWorkspace(workspace);
	const here = withTicks(held.kind === "ready" ? held.ref : undefined, "share");
	const located = useLocate(thing === undefined ? undefined : { workspace, thing });
	const lives = livesAt(located);
	// Where a thing from above lives: the reader's Share there (no hold for a thing living here or the workspace).
	const there = useThingHold(Workspace, lives === undefined || lives === null ? undefined : { workspace: lives });
	if (here === undefined || thing === undefined) return here;
	if (lives === undefined) return undefined;
	return lives === null || shares(there.kind === "ready" ? there.ref : undefined) ? here : undefined;
}

/** Where the located thing comes from (`null`: it lives here; `undefined`: not located as a thing). */
function livesAt(located: ReturnType<typeof useLocate>): WorkspaceId | null | undefined {
	if (located.kind !== "ready") return undefined;
	return located.placement === "people" || located.placement === "workspace" ? undefined : located.row.from;
}

/** Whether `ref` holds Share. */
function shares(ref: Reference<typeof Workspace> | undefined): boolean {
	return withTicks(ref, "share") !== undefined;
}

/**
 * The plugin roles "More roles" offers at `at.workspace` (or on `at.thing` there): those a person's tick names in the
 * kinds of the things here and from above (on a thing: its kind), each once, by name. `at` undefined: none asked (a
 * reader with no menu and no row naming a plugin role holds nothing for them).
 */
export function usePluginRoles(
	at: { readonly workspace: WorkspaceId; readonly thing: ThingId | undefined } | undefined,
): readonly RoleValue[] {
	const kinds = useWatch(useHeld(ThingKindsView, at === undefined ? undefined : {})?.kinds);
	// The management listing: a thing the reader manages without being let in on has its kind's roles too.
	const listed = useThingHold(
		ManagedThingsList,
		at === undefined ? undefined : { workspace: at.workspace, kind: NO_KIND, from: "" },
		LIST,
	);
	const rows = useWatch(listed.kind === "ready" ? listed.ref.list : undefined)?.rows;
	return useMemo(() => {
		if (kinds === undefined || rows === undefined) return NO_ROLES;
		const names = new Set<KindName>();
		for (const row of rows) if (at?.thing === undefined || row.thing === at.thing) names.add(row.kind);
		const roles = new Map<string, RoleValue>();
		for (const name of names) for (const role of rolesOf(kinds[name])) roles.set(role.name, role);
		return roles.size === 0 ? NO_ROLES : [...roles.values()].sort((a, b) => a.name.localeCompare(b.name));
	}, [kinds, rows, at?.thing]);
}

/** The plugin roles a person's ticks of `kind` name (none for a kind not known). */
function rolesOf(kind: KindView | undefined): readonly RoleValue[] {
	if (kind === undefined) return NO_ROLES;
	return kind.ticks.filter((tick) => covers(tick.for, "people")).flatMap((tick) => tick.atLeast.people.roles);
}

/** The management listing's hold names its list: the first answer carries it. */
const LIST = { follow: ["list"] } as const;

/** No plugin roles: one shared empty list. */
const NO_ROLES: readonly RoleValue[] = [];
