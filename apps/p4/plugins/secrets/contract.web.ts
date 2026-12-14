// The secrets plugin's web contract (`@earendil-works/p4/v1/web/secrets`, target §18): the components it offers others,
// as tokens; their implementations come with the plugin's web facet (`Components`). `RecoveryKeyRow`: the owner's row
// showing the recovery key (Settings, This Pi; the backup's Settings beside its notice). `RestoreKey`: a restored Pi's
// ask for it (Home draws it).

import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component tokens. */
const secretsWeb = plugin("pi.secrets");

/** A settings row: the owner's recovery key, shown with Copy in its sheet; nothing for anyone else. */
export const RecoveryKeyRow = secretsWeb.component<Record<never, never>>("recovery-key-row");

/**
 * The owner's card on a restored Pi whose vault key is missing: paste the recovery key, or go on without it; nothing
 * for anyone else, or while no restore asks.
 */
export const RestoreKey = secretsWeb.component<Record<never, never>>("restore-key");
