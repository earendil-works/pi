// The maker of the admin-grid plugin's names (target §2, "Names"): each is `p4-bench-admin-grid.<short>`.
// A module of its own that imports nothing of the plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/p4/v1";

/** The maker of the plugin's names. */
export const adminGridPlugin = plugin("p4-bench-admin-grid");
