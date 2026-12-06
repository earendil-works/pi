// The maker of the rc-tally plugin's names (target §2, "Names"): each is `@earendil-works/p4-tally.<short>`.
// A module of its own that imports nothing of the plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/p4/v1";

/** The maker of the plugin's names. */
export const tallyPlugin = plugin("@earendil-works/p4-tally");
