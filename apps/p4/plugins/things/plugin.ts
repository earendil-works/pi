// The things plugin's maker of names (`pi.things`, as the things layer's own in the base): its pages' catalog and its
// agent tools' names. A module of its own that imports nothing of the plugin's, so every file declaring a name imports
// it without a cycle.

import { plugin } from "@earendil-works/p4/v1";

/** The things plugin's names: `pi.things.<short>`. */
export const thingsPlugin = plugin("pi.things");
