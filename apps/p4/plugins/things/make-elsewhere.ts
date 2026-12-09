// The `MakeElsewhere` registry: a kind whose "new" goes elsewhere than its make step, everywhere the page offers to
// make it (the add sheet, from "+ New" and a place's "New here"): the coding app contributes the session kind, whose
// new one starts on its start screen at the place (`open(place)`). A plugin contributes entries; composed by kind, the
// first in plugin order winning a kind. Page-only: the add sheet's offers read it with the page registries
// (`offers-hold.tsx`), loading until it is known, and a pick takes its caller's `instead` for the kind first, else the
// entry's `open`, else the kind's make step.

import type { KindName, WorkspaceId } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

/** A kind whose "new" at a place opens `open(place)` instead of its make step. */
export type MakeElsewhereEntry = { readonly kind: KindName; readonly open: (place: WorkspaceId) => void };

/** The entries, by kind (the first in plugin order wins a kind). */
export const MakeElsewhere = thingsPlugin.registry<
	readonly MakeElsewhereEntry[],
	ReadonlyMap<KindName, MakeElsewhereEntry>
>("make-elsewhere", { version: 1 });

/** Every contribution's entries by kind, the first in plugin order winning a kind. */
export function byKind(entries: readonly MakeElsewhereEntry[]): ReadonlyMap<KindName, MakeElsewhereEntry> {
	const kinds = new Map<KindName, MakeElsewhereEntry>();
	for (const entry of entries) if (!kinds.has(entry.kind)) kinds.set(entry.kind, entry);
	return kinds;
}
