// The `PiSettings` registry (target §20): plugin settings rows on Pi's Settings face, for owners. Page-only.

import type { ComponentType } from "react";
import { thingsPlugin } from "./plugin.ts";

/** One settings row, ordered within its section. The default section is "This Pi". */
export type PiSetting = {
	readonly key: string;
	readonly order: number;
	readonly section?: "things";
	readonly component: ComponentType;
};

/** The rows, in order. */
export const PiSettings = thingsPlugin.registry<PiSetting, readonly PiSetting[]>("pi-settings", { version: 1 });

/** The contributions' rows in order, then by key. */
export function piSettingsOf(rows: readonly PiSetting[]): readonly PiSetting[] {
	return [...rows].sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
