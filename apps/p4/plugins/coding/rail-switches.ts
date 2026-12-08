// The rail's two switches (target §20, "The rail"): the tree shown ("Show places", on at first) and its things
// ("Places" / "Places and things", off at first), per person on this device, one browser-storage record kept as the
// pane grid keeps a host's arrangement (`useStoredGrid`: per person, quota handling, no store of its own). They move
// into the person's `p4.coding.sidebar` preference with ERNDL-1283.

import { useStoredGrid } from "@earendil-works/p4/v1/web";
import type { RailSwitches } from "./rail-model.ts";

/** The record's key among the person's stored arrangements on this device. */
const KEY = "p4.coding.sidebar";

/** The switches before the person turned any. */
const INITIAL: RailSwitches = { showTree: true, showThings: false };

/** The person's switches on this device, and their change. */
export function useRailSwitches(): readonly [RailSwitches, (switches: RailSwitches) => void] {
	const [switches, set] = useStoredGrid(KEY, { parse: parseSwitches, initial: INITIAL });
	return [switches, set];
}

/** A stored record read back (a trust boundary: storage holds whatever any version wrote); `undefined`: not one. */
export function parseSwitches(value: unknown): RailSwitches | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { showTree, showThings } = value as Record<string, unknown>;
	return typeof showTree === "boolean" && typeof showThings === "boolean" ? { showTree, showThings } : undefined;
}
