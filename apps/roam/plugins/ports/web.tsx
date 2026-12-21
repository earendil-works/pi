// The ports plugin's web facet. Port forwards have no view: opened, their Settings face shows (the forwards, and the
// agents' tools' switches); made, their make form takes the switches. The plugin's texts are given so the ticks are
// labelled in words.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SettingsEthernetIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { PortsKind } from "./contract.ts";
import { ForwardsSettings } from "./forwards-settings.tsx";
import { messages } from "./messages.ts";
import { PORT_CARDS } from "./tool-cards.tsx";
import { PortsMake } from "./tool-switches.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, PortsKind, {
		title: messages.message("kindTitle"),
		icon: SettingsEthernetIcon,
		views: [],
		configuration: true,
		make: { component: PortsMake },
		settings: { component: ForwardsSettings },
		hiddenLine: messages.message("hiddenLine"),
	});
	for (const { tool, card } of PORT_CARDS) toolCard(self, tool, card);
	self.contribute(Translations, messages.translations);
});
