// A target's path rows on the page (target §14, §21): every workspace from Pi down to the target's workspace, each
// named and marked present or inert, and the target's own name where it is a thing, a person or a group. The one place
// the page reads them (the page host checks an address's path against them, an app gets them): today from `Locate`'s
// answer, held through the page's one reference, so the page host and the apps share it. Hooks only, in the base's page
// code (`/v1/web`).

import type { GroupId, PathRow, PersonId, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import type { Target } from "@earendil-works/p4/v1/web";
import { answerCache } from "../api/v1/web/answer-cache.ts";
import { useLocate } from "./lists-page.ts";
import type { LocateAnswer } from "./locate.ts";

/**
 * A target's path rows: loading, denied (no list would show it to this reader), or the rows from Pi down to its
 * workspace with `end`, the thing's, person's or group's own name (none for a workspace).
 */
export type PathRows =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| { readonly kind: "ready"; readonly rows: readonly PathRow[]; readonly end: string | undefined };

/** The path rows of `target` (none: nothing held, loading). */
export function usePathRows(target: Target | undefined): PathRows {
	const located = useLocate(target === undefined ? undefined : locateOf(target));
	return located.kind === "ready" ? rowsOf(located) : located;
}

/** A target located as its path rows: one answer per `Locate` answer, shared by every reader. */
const rowsOf = answerCache((located: Extract<LocateAnswer, { readonly kind: "ready" }>): PathRows => {
	switch (located.placement) {
		case "workspace":
			return { kind: "ready", rows: located.path, end: undefined };
		default:
			return { kind: "ready", rows: located.path, end: located.row.name };
	}
});

/** Whether `rows` are exactly the workspaces `path` names, id by id: an address names its target's real path. */
export function isPathOf(rows: readonly PathRow[], path: readonly string[]): boolean {
	return rows.length === path.length && rows.every(({ workspace }, at) => workspace === path[at]);
}

/** What `Locate` is asked for `target`. */
export function locateOf(target: Target): {
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
	readonly person?: PersonId;
	readonly group?: GroupId;
} {
	switch (target.kind) {
		case "workspace":
			return { workspace: target.workspace };
		case "thing":
			return { workspace: target.workspace, thing: target.thing };
		case "person":
			return { workspace: target.workspace, person: target.person };
		case "group":
			return { workspace: target.workspace, group: target.group };
	}
}
