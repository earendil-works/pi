// The maker of the canvas plugin's names on the page (`/v1/web`'s `plugin`): its page slots and commands, each
// `pi.canvas.<short>`. A module of its own, so every page file declaring one imports it without a cycle.

import { plugin } from "@earendil-works/p4/v1/web";

/** The maker of the plugin's names on the page. */
export const canvasWeb = plugin("pi.canvas");
