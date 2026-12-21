// The terminals plugin's web facet: the Terminals pane, a machine's terminals in its Settings, the tools' cards.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, TerminalIcon } from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsParts } from "@earendil-works/pi-roam/v1/web/environments";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { terminalsCommands } from "./commands.ts";
import { TERMINAL_SWITCHES, TerminalToolsKind } from "./contract.ts";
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
			// Drawing it again attaches to the terminal anew and drops its scrollback on the page: kept mounted while another
			// view shows.
			keepMounted: true,
		}),
	]);
	self.contribute(MachineSettingsParts, [
		{ slot: "end", part: terminalsPlugin.id("machine-terminals"), component: MachineTerminalsPart },
	]);
	terminalToolCards(self);
	terminalsCommands(self);
	self.contribute(Translations, messages.translations);
	switchesPage(self, TerminalToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: TerminalIcon,
		switches: TERMINAL_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			open: { label: messages.message("toolOpen"), line: messages.message("toolOpenLine") },
			send: { label: messages.message("toolSend"), line: messages.message("toolSendLine") },
			read: { label: messages.message("toolRead") },
			capture: { label: messages.message("toolCapture") },
			list: { label: messages.message("toolList") },
			close: { label: messages.message("toolClose"), line: messages.message("toolCloseLine") },
		},
	});
});
