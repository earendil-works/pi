// The places test plugin: `Place`, a workspace kind for a test that needs workspaces of its own (Pi Roam has no generic
// workspace kind). Shipped as source with the API, like the faux model provider.

import { join } from "node:path";
import { ROOT } from "../../../install.ts";

/** The places test plugin's directory, for `testServer({ plugins: [TEST_PLACES] })`. */
export const TEST_PLACES = join(ROOT, "src", "api", "v1", "testing", "places");
