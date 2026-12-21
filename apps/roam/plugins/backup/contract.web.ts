// The backup plugin's web contract (`@earendil-works/pi-roam/v1/web/backup`, target §18): the component it offers others.
// A token only: its implementation comes with the plugin's web facet.

import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";

/** The plugin's names on the page: its component token. */
const backupWeb = plugin("pi.backup");

/**
 * The owner's restore of a new Pi from a backup; nothing for anyone else, or once the Pi is in use. Unframed, with no
 * title of its own: the place showing it gives both (Home's restore act). Given `entry` (the place's own way into the
 * restore, Home's "Restore it from a backup"), it draws that instead, under the same rule: only to Pi's owner while the
 * Pi is new (no session made yet: a restore can still replace it), nothing while that is read or a read failed.
 */
export const RestoreBackup = backupWeb.component<{ readonly entry?: ReactNode }>("restore-backup");
