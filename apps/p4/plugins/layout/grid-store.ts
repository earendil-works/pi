// Each pane grid's arrangement, per person, device and host (target §21, "The pane grid"): one stored page slot of
// the layout plugin's (`GRIDS`, `pi.layout.grids`), a part per host's key. The base keeps it (`pageSlot`): in page
// state for the page's life, so a plugin reload keeps every grid, also one storage refused; and in browser storage per
// person and device, one record per key, read back the first time the page meets the key, written through at each
// change, bounded by evicting the person's least recently used records when storage is full. A record holds the host's
// JSON as it wrote it; the host's own `parse` reads it into its shape (a trust boundary: storage holds whatever any
// version of the host wrote), its `initial` where it refuses it. `useStoredGrid` is a host's hold on one key.

import { type StoredSlotValue, slotOf, useHost, usePageSlot } from "@earendil-works/p4/v1/web";
import { useMemo, useRef } from "react";
import { layoutPlugin } from "./plugin.ts";

/** A grid's arrangement as a host keeps it: its value, its change, and its record's drop (its target is denied). */
export type StoredGrid<G> = readonly [grid: G, set: (grid: G) => void, drop: () => void];

/**
 * Every host's grid, by key: the JSON the host wrote (none: no grid stored). A record is JSON text, so its value is
 * a slot's data as it is; the host's `parse` checks its shape.
 */
const GRIDS = layoutPlugin.pageSlot<StoredSlotValue>("grids", {
	initial: null,
	stored: { version: 1, parse: (value) => value as StoredSlotValue },
});

/**
 * A host's grid `key` for the signed-in person on this device: its stored value read back through `parse`, `initial`
 * when none is (or `parse` refuses it), its change, and its drop (back to none, its record removed). The value is the
 * page's from its first meeting on: a host met again on the key finds what the page kept, another browser tab's later
 * write counting from the next page.
 */
export function useStoredGrid<G extends StoredSlotValue>(
	key: string,
	options: { readonly parse: (value: unknown) => G | undefined; readonly initial: G },
): StoredGrid<G> {
	const handle = slotOf(useHost(), GRIDS, key);
	const [stored, set] = usePageSlot(GRIDS, key);
	// Read once per stored value: a host's inline `parse` and `initial` don't read it again.
	const latest = useRef(options);
	latest.current = options;
	const grid = useMemo(() => (stored === null ? undefined : latest.current.parse(stored)), [stored]);
	const shown = grid ?? options.initial;
	return useMemo(() => [shown, set, handle.remove] as const, [shown, set, handle.remove]);
}
