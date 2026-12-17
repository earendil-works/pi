// The backup plugin's web contract (`@earendil-works/p4/v1/web/backup`, target §18): the components it offers others.
// Tokens only: their implementations come with the plugin's web facet.

import { plugin } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";

/** The plugin's names on the page: its component tokens. */
const backupWeb = plugin("pi.backup");

/**
 * The owner's restore of a new Pi from a backup; nothing for anyone else, or once the Pi is in use. Unframed, with no
 * title of its own: the place showing it gives both (Home's restore act).
 */
export const RestoreBackup = backupWeb.component<Record<never, never>>("restore-backup");

/**
 * Its `children`, only to Pi's owner while the Pi is new (no session made yet: a restore can still replace it); nothing
 * to anyone else, once the Pi is in use, or while that is read. Where the place offers a restore (Home's "Restore it
 * from a backup").
 */
export const RestoreOffered = backupWeb.component<{ readonly children: ReactNode }>("restore-offered");
