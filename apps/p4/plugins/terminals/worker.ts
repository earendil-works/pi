// The terminals plugin on a session's worker: the agents' terminal tools in the namespace `terminal`, given through
// the terminal tools thing in effect, each while its switch is on (`switchedTools`), with the kind's own make, config
// and switch. A terminal opens where the calling conversation works, read from the open harness at the call.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { conversationKey } from "@earendil-works/p4/v1/harness";
import { WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { SessionHarness, switchedTools, switchesTools } from "@earendil-works/p4/v1/worker/harness";
import { TERMINAL_SWITCHES, TerminalToolsKind } from "./contract.ts";
import { terminalsPlugin } from "./plugin.ts";
import { TERMINAL_TOOLS } from "./tool-names.ts";
import { terminalTools } from "./tools.ts";

export default defineFacet((host, self) => {
	switchesTools(self, TerminalToolsKind, {
		description: "Terminal tools: which of the terminal tools (`terminal`) the agents at and below their place get.",
		names: TERMINAL_SWITCHES,
		seed: "Terminal tools",
	});
	// The tools read registries (the session, the open harness): a facet's setup only contributes, so they come from a
	// host-lifetime object of its own.
	contribute(host, terminalsPlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		const harness = self.registry(SessionHarness);
		switchedTools(
			self,
			TerminalToolsKind,
			{
				name: TERMINAL_TOOLS,
				description:
					"The session's terminals, the ones people watch in the Terminals pane: drive interactive programs, " +
					"dev servers, REPLs and editors in them. Never instead of bash for plain commands.",
			},
			terminalTools(session, async (conversation, context) =>
				harness.value?.location(conversationKey(conversation), context),
			),
		);
	});
});
