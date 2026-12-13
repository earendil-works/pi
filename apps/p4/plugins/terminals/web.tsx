// The terminals plugin's web facet: the Terminals pane as a side entry of a session view (`SessionParts`, piece
// `<terminal>`, opening under the transcript), a machine's terminals at the end of every machine's Settings part (`MachineSettingsParts`), the
// agents' terminal tools' cards (`tool-cards.tsx`), and the plugin's texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { TerminalIcon } from "@earendil-works/p4/v1/web";
import { MachineSettingsParts } from "@earendil-works/p4/v1/web/environments";
import { SessionParts, sidePart } from "@earendil-works/p4/v1/web/transcript";
import { TerminalsPane } from "./contract.web.ts";
import { MachineTerminalsPart } from "./machine-terminals-part.tsx";
import { messages } from "./messages.ts";
import { terminalsPlugin } from "./plugin.ts";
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
		}),
	]);
	self.contribute(MachineSettingsParts, {
		part: terminalsPlugin.id("machine-terminals"),
		component: MachineTerminalsPart,
	});
	terminalToolCards(self);
	self.contribute(Translations, messages.translations);
});
