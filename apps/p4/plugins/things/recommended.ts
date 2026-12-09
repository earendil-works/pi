// The `Recommended` registry (target §18, §19): what "+ New" puts first at a place. Anyone contributes (the place's
// workspace kind's plugin, an app, a third party), contributions each a list of entries: an entry names a workspace
// kind (`place`), optionally the app
// drawing it (`app`; none: in every app), and the kinds it recommends there, in order. Composed by the place's kind
// (`byPlace`); the page reads, for a place and the app drawing it, the entries of its workspace kind in plugin order,
// filtered by what `makes` offers the reader (`recommendedAt`). Page-only in use; data only (tokens, no components).

import type { KindName, ViewId } from "@earendil-works/p4/v1";
import type { AnyKind } from "./kind.ts";
import type { Makes } from "./makes.ts";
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

/** Every contribution's entries (in plugin order) by the place's workspace kind name, each kind's in that order. */
export function byPlace(entries: readonly RecommendedEntry[]): RecommendedByPlace {
	const places = new Map<KindName, RecommendedEntry[]>();
	for (const entry of entries) {
		const own = places.get(entry.place.name);
		if (own === undefined) places.set(entry.place.name, [entry]);
		else own.push(entry);
	}
	return places;
}

/** The entries for a place of kind `place` drawn by `app`: those naming no app, and those naming it. */
export function entriesAt(
	places: RecommendedByPlace,
	place: KindName,
	app: ViewId | undefined,
): readonly RecommendedEntry[] {
	return (places.get(place) ?? []).filter((entry) => entry.app === undefined || entry.app === app);
}

/**
 * The kinds recommended at a place of kind `place` drawn by `app` (`undefined`: no app), in plugin order and each
 * entry's order, each once (its first place), only those `makes` offers the reader there: an entry naming an app counts
 * only while that app draws, one naming none everywhere.
 */
export function recommendedAt(
	places: RecommendedByPlace,
	place: KindName,
	app: ViewId | undefined,
	makes: Makes,
): readonly KindName[] {
	const kinds: KindName[] = [];
	for (const entry of entriesAt(places, place, app)) {
		// A handful of kinds against a short `makes`: a scan, no index to build per call.
		for (const { name } of entry.kinds) if (makes.includes(name) && !kinds.includes(name)) kinds.push(name);
	}
	return kinds;
}
