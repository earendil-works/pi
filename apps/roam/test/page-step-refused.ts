// A page step of an apply that is refused, as when a base file the page read changed under the server (`applying.ts`):
// the open pages keep the plugins' old page code, so what the apply was to take from them stays owed.

import { mock } from "node:test";
import { INSTALLED_BASES } from "../src/base-code.ts";

/** Refuses each page step of this process's servers until the answered function is called. */
export function refusePageSteps(): () => void {
	const refused = mock.method(INSTALLED_BASES, "pageRead", () => ["base.ts"]);
	return () => refused.mock.restore();
}
