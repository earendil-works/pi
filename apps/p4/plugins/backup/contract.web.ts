// The backup plugin's web contract (`@earendil-works/p4/v1/web/backup`, target §18): the component it offers others, as
// a token; its implementation comes with the plugin's web facet (`Components`). `RestoreBackup`: the owner's card
// restoring a new Pi from a backup (the home app shows it first; a first-run screen embeds it).

import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component token. */
const backupWeb = plugin("pi.backup");

/** The owner's restore of a new Pi from a backup; nothing for anyone else, or once the Pi is in use. */
export const RestoreBackup = backupWeb.component<Record<never, never>>("restore-backup");
