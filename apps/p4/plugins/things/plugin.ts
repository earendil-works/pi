// The things plugin's maker of names: `pi.things`, which it shares with the things layer in the base (two code owners
// of one plugin name, as the layer keeps its stored `pi.things.<short>` names). The plugin declares only
// `pi.things.page`, its pages' catalog (`page-messages.ts`), and `pi.things.renaming`, a page slot (`renaming.ts`,
// through `/v1/web`'s maker of the same name); every other `pi.things.<short>` is the layer's, so a new
// name here is checked against the layer's first. A module of its own that imports nothing of the plugin's, so every
// file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/p4/v1";

/** The things plugin's names: `pi.things.<short>`. */
export const thingsPlugin = plugin("pi.things");
