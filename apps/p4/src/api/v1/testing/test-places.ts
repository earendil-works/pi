// The places test plugin (`places/` beside this module, shipped as source with the API like the faux model provider):
// `Place`, a workspace kind that holds things, people and workspaces, with no look and no things of its own, for a
// test that needs workspaces of its own (p4 has no generic workspace kind). Loaded into a test server with `plugins`;
// `kindServer` loads it beside the kind's plugin.

import { join } from "node:path";
import { ROOT } from "../../../install.ts";

/** The places test plugin's directory, for `testServer({ plugins: [TEST_PLACES] })`. */
export const TEST_PLACES = join(ROOT, "src", "api", "v1", "testing", "places");
