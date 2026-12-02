// The lists probe's World view (`useWorldView`'s case in `lists-page.test.ts`): the plain workspaces right in a
// workspace touched after the screen's `since`, or kept open by it, by name. Registered by the probe's server facet,
// named by its page.

import { defineWorldView } from "@earendil-works/p4/v1";

/** The plain workspaces right in a workspace, recent or kept, by name. */
export const Recent = defineWorldView("lists-probe.recent", {
	of: { kind: "kinds", kinds: ["things.plain"] },
	depth: "here",
	where: { op: "or", of: [{ op: "since", field: "touchedAt" }, { op: "kept" }] },
	sort: [{ by: "name", dir: "asc" }],
});
