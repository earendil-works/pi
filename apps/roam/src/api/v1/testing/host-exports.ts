// The test process's host packages' names (Chord's `HostExports`; its decision "A plugin's import of a name its host
// package lacks fails the build"): read once per test process for Pi Roam's own package and shared by every test
// server, `testPlugin`, `workerScripts` and `pluginFacet`, as a server reads them once for its life. Its contract is
// the facet cache's and the build memo's: a test process never edits the checkout's host packages (tests edit copies).
// One per test process: the harness is never reloaded, so module-level by design, as the facet cache is.

import { HostExports } from "@earendil-works/chord/plugins";
import { PLUGIN_HOSTS } from "../../../install.ts";

/** The host packages' names, read once in this test process. */
export const HOST_EXPORTS = new HostExports(PLUGIN_HOSTS);
