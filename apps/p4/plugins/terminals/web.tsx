// The terminals plugin's web facet: the Terminals pane, a machine's terminals in its Settings, the tools' cards.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { TerminalIcon } from "@earendil-works/p4/v1/web";
import { MachineSettingsParts } from "@earendil-works/p4/v1/web/environments";
import { SessionParts, sidePart } from "@earendil-works/p4/v1/web/transcript";
import { terminalsCommands } from "./commands.ts";
import { TerminalsPane } from "./contract.web.ts";
import { MachineTerminalsPart } from "./machine-terminals-part.tsx";
import { messages } from "./messages.ts";
import { terminalsPlugin } from "./plugin.ts";
import { TerminalsCommands } from "./side-commands.tsx";
import { terminalRoute } from "./terminal-route.ts";
import { TerminalsPane as TerminalsPaneView } from "./terminals-pane.tsx";
import { terminalToolCards } from "./tool-cards.tsx";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: TerminalsPane,
			title: messages.message("title"),
			icon: TerminalIcon,
			component: TerminalsPaneView,
			route: terminalRoute,
			// A terminal works beside the conversation it serves: under it, the transcript keeping most of the height.
			placement: "below",
			commands: TerminalsCommands,
		}),
	]);
	self.contribute(MachineSettingsParts, {
		part: terminalsPlugin.id("machine-terminals"),
		component: MachineTerminalsPart,
	});
	terminalToolCards(self);
	terminalsCommands(self);
	self.contribute(Translations, messages.translations);
});
