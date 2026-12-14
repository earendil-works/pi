// The rail's things switch (target §20, "The rail"): whether the tree shows each level's things too (off at first),
// per person on this device, one browser-storage record kept as the pane grid keeps a host's arrangement
// (`useStoredGrid`: per person, quota handling, no store of its own). It moves into the person's `pi.coding.sidebar`
// preference with ERNDL-1283.

import { useStoredGrid } from "@earendil-works/p4/v1/web/layout";
import { useMemo } from "react";
import { codingPlugin } from "./plugin.ts";
import type { RailSwitches } from "./rail-model.ts";

/** The record's key among the person's stored arrangements on this device. */
const KEY = codingPlugin.id("sidebar");

/** The switch before the person turned it. */
const INITIAL: RailSwitches = { showThings: false };

/** The person's switch on this device, and its change. */
export function useRailSwitches(): readonly [RailSwitches, (switches: RailSwitches) => void] {
	const [switches, set] = useStoredGrid(KEY, { parse: parseSwitches, initial: INITIAL });
	return useMemo(() => [switches, set] as const, [switches, set]);
}

/**
 * A stored record read back (a trust boundary: storage holds whatever any version wrote, an earlier one a `showTree`
 * beside it, left unread); `undefined`: not one.
 */
export function parseSwitches(value: unknown): RailSwitches | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { showThings } = value as Record<string, unknown>;
	return typeof showThings === "boolean" ? { showThings } : undefined;
}
