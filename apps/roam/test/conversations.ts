// The sessions plugin's `Conversations` for a worker test's world that runs without that plugin: its real functions, as
// `testHarness` serves them.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveConversations } from "../src/api/v1/testing/conversations.ts";

/** Serves `Conversations` alone, as the sessions plugin's worker facet does. */
export const CONVERSATIONS = {
	name: "test-conversations",
	facet: defineFacet(serveConversations),
};
