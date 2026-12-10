// The harness plugin's texts people see (decision 65): the refusals a person or an agent can cause on a session's
// worker.

import { harnessPlugin } from "./plugin.ts";

/** The harness plugin's texts, by key. */
export const messages = harnessPlugin.messages({
	en: {
		workEnded: "This session's work ended: it was archived or removed.",
	},
});
