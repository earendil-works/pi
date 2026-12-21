// The maker of the layout plugin's names (`pi.layout.<short>`).
// A module of its own that imports nothing of the plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The maker of the plugin's names. */
export const layoutPlugin = plugin("pi.layout");
