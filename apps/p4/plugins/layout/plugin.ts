// The maker of the layout plugin's names (target §2, "Names"): each is `@earendil-works/p4-layout.<short>`.
// A module of its own that imports nothing of the plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/p4/v1";

/** The maker of the plugin's names. */
export const layoutPlugin = plugin("@earendil-works/p4-layout");
