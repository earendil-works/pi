// The `PiSettings` registry (target §20): plugin settings rows on Pi's Settings face, for owners. Page-only.

import type { ComposeContext, RegistryTable } from "@earendil-works/pi-roam/v1";
import type { ComponentType } from "react";
import { collectedByKey } from "./collect.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * One settings row, a place registry's entry: its group (`this-pi`, the owners' This Pi; `things`, after Pi's things),
 * its name (`<plugin>.<name>`), its place in its group (the chrome's Plugins 10 and Policy 11 in This Pi; ties in
 * plugin order) and its component, which draws the row.
 */
export type PiSetting = {
	readonly slot: "this-pi" | "things";
	readonly part: string;
	readonly order: number;
	readonly component: ComponentType;
};

/** Every plugin's rows, by `order`, ties in plugin order; a `part` contributed twice is reported, the first kept. */
// 2: entries as an array, each with `slot` and `part` (they were `section`, left out for This Pi, and `key`).
export const PiSettings = thingsPlugin.registry<readonly PiSetting[], readonly PiSetting[]>("pi-settings", {
	version: 2,
});

/** Composes `PiSettings` (see the registry). */
export function piSettingsOf(
	table: RegistryTable<readonly PiSetting[]>,
	{ report }: ComposeContext,
): readonly PiSetting[] {
	// A stable sort keeps plugin order among ties.
	return Array.from(collectedByKey(table, (row) => row.part, report).values(), ({ value }) => value).sort(
		(a, b) => a.order - b.order,
	);
}
