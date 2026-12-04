// The session marks probe's Selection (`session-mark.test.ts`): every session anywhere below a workspace, by name.

import { defineSelection, SessionWorkspace } from "@earendil-works/p4/v1";

/** Every session anywhere below, by name. */
export const AllSessions = defineSelection("session-marks-probe.all", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});
