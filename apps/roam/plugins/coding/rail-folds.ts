// The rail's folds (target §20, "The rail"): how each level stands, the root's Archive and a level's folds of things,
// kept per person on this device in stored page slots, per rail root.
// Only the person's own folds and expansions are stored. A level the address's path opened is page state alone: a page
// load opens the path it starts at and what the person opened, never every place visited before. A stored record is
// read once the page knows its person (page.md, "page slots"), so a fold the person chose shows from then on.
// A session the start screen just made opens every level of its path, also one the person folded: they asked for it
// there, and a folded project would hide the session they now look at.

import { bool, type Host, nullable, type PathRow, type Principal, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { slotOf, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { Opening } from "./rail-model.ts";
import { codingWeb } from "./web-plugin.ts";

/** A fold of the rail other than a level's: the root's Archive or hidden sessions, a level's things from above or disabled, a group. */
export type RailFold =
	| { readonly kind: "archive" | "hidden-sessions" }
	| { readonly kind: "above" | "hidden"; readonly level: WorkspaceId }
	| {
			readonly kind: "group";
			readonly level: WorkspaceId;
			/** Where the group is listed: the level's own things, or behind its fold of things from above. */
			readonly among: "here" | "above";
			readonly group: string;
	  };

/** How level `workspace` of the rail rooted at `root` stands: the person's fold first, then the address's path. */
export function useOpening(root: WorkspaceId, workspace: WorkspaceId): Opening {
	const key = levelKey(root, workspace);
	const [chosen] = usePageSlot(Chosen, key);
	const [reached] = usePageSlot(Reached, key);
	if (chosen === false) return "folded";
	// A level on the path is read as the path opened it, also where the person opened it before: a record read after
	// the first paint must not swap its level's hold for another.
	if (reached === true) return "path";
	return chosen === true ? "person" : "folded";
}

/**
 * Marks the levels on `path` of the rail rooted at `root` reached: each opens unless the person folded it; all of them
 * where the path ends at the session just started there (`startedIn`), the person's folds on it let go. A session is
 * never reached: its things open only by the person, so visiting sessions doesn't unfold them one by one.
 */
export function reachLevels<P extends Principal>(root: WorkspaceId, path: readonly PathRow[], host: Host<P>): void {
	const started = slotOf(host, Started, root);
	const opensAll = path.length > 0 && started.read() === path.at(-1)?.workspace;
	if (opensAll) started.set(undefined);
	for (const { workspace, kind } of path) {
		if (kind === SessionWorkspace.name) continue;
		if (opensAll) {
			const chosen = slotOf(host, Chosen, levelKey(root, workspace));
			if (chosen.read() === false) chosen.set(null);
		}
		const reached = slotOf(host, Reached, levelKey(root, workspace));
		if (reached.read() === undefined) reached.set(true);
	}
}

/** Marks `session`, just made by the start screen of the rail rooted at `root`: arriving at it opens its whole path. */
export function startedIn<P extends Principal>(root: WorkspaceId, session: WorkspaceId, host: Host<P>): void {
	slotOf(host, Started, root).set(session);
}

/** The person opens (`open`) or folds level `workspace` of the rail rooted at `root`. */
export function foldLevel<P extends Principal>(
	root: WorkspaceId,
	workspace: WorkspaceId,
	open: boolean,
	host: Host<P>,
): void {
	slotOf(host, Chosen, levelKey(root, workspace)).set(open);
}

/** Whether `fold` of the rail rooted at `root` is open, and its change. */
export function useRailFold(root: WorkspaceId, fold: RailFold): readonly [boolean, (open: boolean) => void] {
	return usePageSlot(Folds, foldKey(root, fold));
}

/** How the person left each level: open, folded; `null`: they never did, the path decides. */
const Chosen = codingWeb.pageSlot<boolean | null>("rail-level", {
	initial: null,
	stored: { version: 1, schema: nullable(bool()) },
});

/** The levels the address's path reached in this page: page state alone (see the file's head). */
const Reached = codingWeb.pageSlot<true | undefined>("rail-reached", { initial: undefined });

/** The session the start screen of each rail root made last, until the address reaches it: page state alone. */
const Started = codingWeb.pageSlot<WorkspaceId | undefined>("rail-started", { initial: undefined });

/** Whether each `RailFold` is open: folded until the person opens it. */
const Folds = codingWeb.pageSlot<boolean>("rail-fold", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/** The part level `workspace` of the rail rooted at `root` keeps. */
function levelKey(root: WorkspaceId, workspace: WorkspaceId): string {
	return `${root}:${workspace}`;
}

/** The part `fold` of the rail rooted at `root` keeps. */
function foldKey(root: WorkspaceId, fold: RailFold): string {
	switch (fold.kind) {
		case "archive":
		case "hidden-sessions":
			return `${root}:${fold.kind}`;
		case "above":
		case "hidden":
			return `${root}:${fold.level}:${fold.kind}`;
		case "group":
			return `${root}:${fold.level}:group:${fold.among}:${fold.group}`;
	}
}
