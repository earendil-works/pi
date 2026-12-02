// The lists probe's World view (`useWorldView`'s case in `lists-page.test.ts`): the plain workspaces right in a
// workspace touched after the screen's `since`, or kept open by it, by name; and two workspace kinds for
// `useChildren`'s `kinds`. Registered by the probe's server facet, named by its page.

import { defineWorkspace, defineWorldView, obj } from "@earendil-works/p4/v1";

/** Two workspace kinds for `useChildren`'s `kinds` (served by the probe's server facet). */
export const Beta = defineWorkspace("lists-probe.beta", { leaf: false, makers: "people", input: obj({}) });
export const Alpha = defineWorkspace("lists-probe.alpha", { leaf: false, makers: "people", input: obj({}) });

/** The plain workspaces right in a workspace, recent or kept, by name. */
export const Recent = defineWorldView("lists-probe.recent", {
	of: { kind: "kinds", kinds: ["things.plain"] },
	depth: "here",
	where: { op: "or", of: [{ op: "since", field: "touchedAt" }, { op: "kept" }] },
	sort: [{ by: "name", dir: "asc" }],
});
