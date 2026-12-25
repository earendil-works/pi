// The agent to agent plugin on a session's worker: the broker tools (`tools.ts`) through the thing in effect, each
// while its switch is on (`switchedTools`), named under the kind with its own make, config, switch and inbox
// (`switchesTools`), every one the main conversation's only; and one always-installed extension with the receiver's
// prompt section (`receiver.ts`), given in the main conversation while its agent may reply. Code mode lists the
// namespace in every request in one line; how to use it comes on demand (`api("pi__agent_to_agent__messages")`).

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	HeldThings,
	SessionSettings,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { A2A_SWITCHES, MessagesKind } from "./contract.ts";
import { agentToAgentPlugin } from "./plugin.ts";
import { receiverSection } from "./receiver.ts";
import { A2A_DESCRIPTION, A2A_INSTRUCTIONS, brokerTools, inboxTool } from "./tools.ts";

export default defineFacet((host) => {
	// The tools read the holding and the section the settings (which conversation is main): a registry is read from an
	// object's `self`.
	contribute(host, agentToAgentPlugin.id("agent"), (part) => {
		const held = part.registry(HeldThings);
		part.contribute(HarnessPlugins, [
			defineExtension({
				name: agentToAgentPlugin.id("receiver"),
				sections: [receiverSection(part.registry(SessionSettings))],
			}),
		]);
		switchedTools(part, MessagesKind, brokerTools(held));
		switchesTools(part, MessagesKind, {
			description: A2A_DESCRIPTION,
			instructions: A2A_INSTRUCTIONS,
			names: A2A_SWITCHES,
			seed: "Agent to agent tools",
			makes: "a message",
			own: () => [inboxTool()],
			scope: "main",
		});
	});
});
