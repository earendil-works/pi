// Which app the page host would draw a workspace with while its own Opens with is Default (target §21).
// Asked of the base (the host's own `pickApp`, the workspace's Opens with cleared): a page never recomputes the rule.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { pickApp } from "./app-order.ts";
import { Apps, type RegisteredApp } from "./apps.ts";
import { useLocate } from "./lists-page.ts";

/** An address naming no app or view: Default. */
const DEFAULT_FACE = { kind: "none" } as const;

/**
 * The app that draws workspace `workspace` while its own Opens with is Default: the deepest app named on its path
 * above it, as the page host picks it; `undefined` while the path loads, for no workspace, or where no app would.
 */
export function useOpensWith(workspace: WorkspaceId | undefined): RegisteredApp | undefined {
	const located = useLocate(workspace === undefined ? undefined : { kind: "workspace", workspace });
	const registered = useRegistry(Apps);
	if (located.kind !== "ready") return undefined;
	const own = located.path.at(-1);
	if (own === undefined) return undefined;
	const pick = pickApp(DEFAULT_FACE, [...located.path.slice(0, -1), { ...own, opensWith: null }], registered);
	return pick.kind === "app" ? pick.app : undefined;
}
