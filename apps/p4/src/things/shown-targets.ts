// The paths this page showed each target at (target §21, "Back, reload, links"; ERNDL-1343): what lets the page host
// follow a target that moved. An address naming a path the page showed its target at, whose path rows now differ, is
// that target having moved (it or a workspace above it): the open page itself, and a Back or Forward to an entry pushed
// before the move. In memory for the document's life: a reload, another tab and a cold link know none of it, so an
// address naming another path than its target's stays Not available, never rewritten. One entry per target the page
// showed, a path each place it showed it at (what its history holds). Data only: the base bundle carries this file
// through `page-view.ts`.

import type { Target } from "@earendil-works/p4/v1/web";

/** The paths each target was shown at, by target (`keyOf`), each path its ids joined by `/`. */
const shown = new Map<string, Set<string>>();

/** Records that the page showed `target` at `path` (its real path then). */
export function showedAt(target: Target, path: readonly string[]): void {
	const key = keyOf(target);
	const paths = shown.get(key) ?? new Set<string>();
	shown.set(key, paths);
	paths.add(path.join("/"));
}

/** Whether the page showed `target` at `path` before. */
export function wasShownAt(target: Target, path: readonly string[]): boolean {
	return shown.get(keyOf(target))?.has(path.join("/")) === true;
}

/** A target's key: its kind and ids (no id holds a `/`). */
function keyOf(target: Target): string {
	switch (target.kind) {
		case "workspace":
			return `w/${target.workspace}`;
		case "thing":
			return `t/${target.workspace}/${target.thing}`;
		case "person":
			return `p/${target.workspace}/${target.person}`;
		case "group":
			return `g/${target.workspace}/${target.group}`;
	}
}
