// The terminals plugin on a session's worker: the agents' terminal tools in the namespace `pi__terminals__tools`, given through
// the terminal tools thing in effect, each while its switch is on (`switchedTools`), with the kind's own make, config
// and switch. A terminal opens where the calling conversation works, read from the open harness at the call.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { TERMINAL_SWITCHES, TerminalToolsKind } from "./contract.ts";
import { terminalsPlugin } from "./plugin.ts";
import { terminalTools } from "./tools.ts";

export default defineFacet((host, self) => {
	switchesTools(self, TerminalToolsKind, {
		description:
			"Terminals people watch in the Terminals pane: drive interactive programs, dev servers, REPLs and editors; " +
			"never instead of bash.",
		names: TERMINAL_SWITCHES,
		seed: "Terminal tools",
		makes: "a terminal",
	});
	// The tools read registries (the session, the open harness): a facet's setup only contributes, so they come from a
	// host-lifetime object of its own.
	contribute(host, terminalsPlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		const harness = self.registry(SessionHarness);
		switchedTools(
			self,
			TerminalToolsKind,
			terminalTools(session, async (conversation, context) =>
				harness.value?.location(conversationKey(conversation), context),
			),
		);
	});
});
