// The things plugin's maker of names: `pi.things`, which it shares with the things layer in the base. The built-in
// plugin loads as `things`; the core facet loads as `pi.things`. The plugin declares its pages' catalog (`pi.things.page`)
// and its picker extension (`pi.things.party-picker-candidates`); new names here must not collide with the base's.

import { plugin } from "@earendil-works/p4/v1";

/** The things plugin's names: `pi.things.<short>`. */
export const thingsPlugin = plugin("pi.things");
