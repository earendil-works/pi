// The `Recommended` registry (target §18, §19): what "+ New" puts first at a place. Anyone contributes (the place's
// workspace kind's plugin, an app, a third party), contributions each a list of entries: an entry names a workspace
// kind (`place`), optionally the app
// drawing it (`app`; none: in every app), and the kinds it recommends there, in order. The page reads, for a place and
// the app drawing it, the entries of its workspace kind in plugin order, filtered by what `makes` offers the reader.
// Page-only in use; data only (tokens, no components).

import type { KindName, ViewId } from "@earendil-works/p4/v1";
import type { AnyKind } from "./kind.ts";
import { thingsPlugin } from "./plugin.ts";
import type { WorkspaceKind } from "./workspace.ts";

/**
 * One contribution: at workspaces of kind `place`, drawn by `app` (left out: by any app), "+ New" offers `kinds`
 * first, in this order (thing kinds and workspace kinds alike).
 */
export type RecommendedEntry = {
	readonly place: WorkspaceKind;
	readonly app?: ViewId;
	readonly kinds: readonly (AnyKind | WorkspaceKind)[];
};

/** Every contribution, by the place's workspace kind name: each kind's entries in plugin order. */
export type RecommendedByPlace = ReadonlyMap<KindName, readonly RecommendedEntry[]>;

/** What "+ New" recommends per place kind and app (see the file's head). */
export const Recommended = thingsPlugin.registry<readonly RecommendedEntry[], RecommendedByPlace>("recommended", {
	version: 1,
});
