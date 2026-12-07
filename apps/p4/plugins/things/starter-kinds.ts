// The kinds a plain workspace's make form offers to start with (target §8 "Things a workspace is made with", §18):
// the thing kinds `Recommended` names for a plain workspace (for the app drawing the page), in its order, that have
// no make form of their own (a starter's input is `{}`), and that a person may make (`make` for people or for all).
// Workspace kinds are never starters (`makeWorkspace`'s `things` are things). The server checks each against the
// maker's `makes` at the new workspace in the make's one commit. Data only.

import type { KindName, ViewId } from "@earendil-works/p4/v1";
import type { KindView } from "./kinds-view.ts";
import type { RecommendedByPlace } from "./recommended.ts";

/** The starter kinds offered for a new workspace of kind `place` drawn by `app` (see the file's head). */
export function starterKinds(
	places: RecommendedByPlace,
	place: KindName,
	app: ViewId | undefined,
	kinds: Readonly<Record<string, KindView>>,
	hasForm: (kind: KindName) => boolean,
): readonly KindName[] {
	const offered: KindName[] = [];
	for (const entry of places.get(place) ?? []) {
		if (entry.app !== undefined && entry.app !== app) continue;
		for (const { name } of entry.kinds) {
			const make = kinds[name]?.make;
			if (make === undefined || make === null || make.for === "agents") continue;
			if (!hasForm(name) && !offered.includes(name)) offered.push(name);
		}
	}
	return offered;
}
