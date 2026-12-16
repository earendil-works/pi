// The backup plugin's web contract (`@earendil-works/p4/v1/web/backup`, target §18): the component it offers others.
// A token only: its implementation comes with the plugin's web facet.

import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component token. */
const backupWeb = plugin("pi.backup");

/**
 * The owner's restore of a new Pi from a backup; nothing for anyone else, or once the Pi is in use. Its card draws no
 * padding: the drawer's box pads it (Home's setup boxes).
 */
export const RestoreBackup = backupWeb.component<Record<never, never>>("restore-backup");
