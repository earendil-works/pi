// The ports plugin's web facet: the port forward tools' page (their switches, in Settings and the make form), a machine's
// forwards in its Settings, the tools' cards. The plugin's texts are given so the ticks are labelled in words.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, SettingsEthernetIcon } from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsParts } from "@earendil-works/pi-roam/v1/web/environments";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { PORTS_SWITCHES, PortsKind } from "./contract.ts";
import { MachineForwardsPart } from "./machine-forwards-part.tsx";
import { messages } from "./messages.ts";
import { portsPlugin } from "./plugin.ts";
import { PORT_CARDS } from "./tool-cards.tsx";

export default defineFacet((_host, self) => {
	switchesPage(self, PortsKind, {
		makeRow: CheckRow,
		title: messages.message("kindTitle"),
		icon: SettingsEthernetIcon,
		switches: PORTS_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("hiddenLine"),
		labels: {
			list: { label: messages.message("toolList") },
			open: { label: messages.message("toolOpen"), line: messages.message("toolOpenLine") },
			close: { label: messages.message("toolClose") },
		},
	});
	self.contribute(MachineSettingsParts, [
		{ slot: "end", part: portsPlugin.id("machine-forwards"), component: MachineForwardsPart },
	]);
	for (const { tool, card } of PORT_CARDS) toolCard(self, tool, card);
	self.contribute(Translations, messages.translations);
});
