// The `PiSettings` registry (target §20): the rows of Pi's "This Pi" group, the install's own settings (not things).
// For its owners. The things layer draws its Start app row itself. Page-only.

import type { ComponentType } from "react";
import { thingsPlugin } from "./plugin.ts";

/** One row of "This Pi": its key, where it stands (lower first), and its component (a settings row, `rows.tsx`). */
export type PiSetting = { readonly key: string; readonly order: number; readonly component: ComponentType };

/** The rows, in order. */
export const PiSettings = thingsPlugin.registry<PiSetting, readonly PiSetting[]>("pi-settings", { version: 1 });

/** The contributions' rows in order, then by key. */
export function piSettingsOf(rows: readonly PiSetting[]): readonly PiSetting[] {
	return [...rows].sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
