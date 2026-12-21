// The session marks probe's Selection (`session-mark.test.ts`): every session anywhere below a workspace, by name.

import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { sessionMarksProbePlugin } from "./plugin.ts";

/** Every session anywhere below, by name. */
export const AllSessions = sessionMarksProbePlugin.selection("all", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});
