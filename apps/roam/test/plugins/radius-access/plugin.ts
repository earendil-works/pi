// The maker of the radius-access plugin's names (target §2, "Names"): each is `roam-test-radius-access.<short>`.
// A module of its own that imports nothing of the plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const radiusAccessPlugin = plugin("roam-test-radius-access");
