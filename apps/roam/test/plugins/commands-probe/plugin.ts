// The maker of the commands-probe plugin's names (target §2, "Names"): each is `roam-test-commands-probe.<short>`. A
// module of its own that imports nothing of the plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const commandsProbePlugin = plugin("roam-test-commands-probe");
