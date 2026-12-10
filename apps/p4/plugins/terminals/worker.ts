// The terminals plugin on a session's worker: the agents' terminal tools (`tools.ts`), one always-installed extension
// whose namespace `terminal` code mode lists in every request. A terminal opens where the calling conversation works,
// read from the open harness (`SessionHarness`) at the call.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { conversationKey } from "@earendil-works/p4/v1/harness";
import { defineExtension, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { HarnessPlugins, SessionHarness } from "@earendil-works/p4/v1/worker/harness";
import { terminalsPlugin } from "./plugin.ts";
import { TERMINAL_TOOLS } from "./tool-names.ts";
import { terminalTools } from "./tools.ts";

export default defineFacet((host) => {
	// The extension reads registries (the session, the open harness): a facet's setup only contributes, so it comes from
	// a host-lifetime object of its own.
	contribute(host, terminalsPlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		const harness = self.registry(SessionHarness);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: terminalsPlugin.id("agent"),
				namespace: {
					name: TERMINAL_TOOLS,
					description:
						"The session's terminals, the ones people watch in the Terminals pane: drive interactive programs, " +
						"dev servers, REPLs and editors in them. Never instead of bash for plain commands.",
				},
				tools: terminalTools(session, async (conversation, context) =>
					harness.value?.location(conversationKey(conversation), context),
				),
			}),
		]);
	});
});
