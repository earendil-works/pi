// The bench plugin's view token: what its web facet registers its view under.

import { adminGridPlugin } from "./plugin.ts";

/** The panes view (`p4-bench-admin-grid.panes`), on every workspace. */
export const PanesView = adminGridPlugin.view("panes");
