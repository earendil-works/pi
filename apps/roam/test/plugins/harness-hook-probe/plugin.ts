// The maker of the harness hook probe's names (target §2, "Names"): each is `roam-test-harness-hook-probe.<short>`.
// A module of its own that imports nothing of the plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const harnessHookProbePlugin = plugin("roam-test-harness-hook-probe");
