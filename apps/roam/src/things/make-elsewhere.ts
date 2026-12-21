// The `MakeElsewhere` registry: kinds whose "new" goes elsewhere than their make step (the coding app's sessions).
// Composed by kind, the first in plugin order winning a kind. Page-only. A pick takes its caller's `instead` for the
// kind first, else the entry's `open`, else the kind's make step.

import type { KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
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
