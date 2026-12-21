// The maker of the transcript plugin's names on the page (`/v1/web`'s `plugin`): its component tokens, side entries
// and page slots, each `pi.transcript.<short>`. A module of its own, so every page file declaring one imports it
// without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The maker of the plugin's names on the page. */
export const transcriptWeb = plugin("pi.transcript");
