// The ports plugin's web facet: the port forwards' look (their title and icon, in lists and Settings; no view: opened,
// their Settings face shows), their Settings part (`forwards-settings.tsx`), the agents' tools' cards
// (`tool-cards.tsx`), and the plugin's texts, so the ticks are labelled in words.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { LanIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { toolCard } from "@earendil-works/p4/v1/web/transcript";
import { PortsKind } from "./contract.ts";
import { ForwardsSettings } from "./forwards-settings.tsx";
import { messages } from "./messages.ts";
import { portsPlugin } from "./plugin.ts";
import { PORT_CARDS } from "./tool-cards.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: portsPlugin.name, title: messages.message("plugin"), icon: LanIcon });
	thingPage(self, PortsKind, {
		title: messages.message("kindTitle"),
		icon: LanIcon,
		views: [],
		configuration: true,
		settings: { component: ForwardsSettings },
		hiddenLine: messages.message("hiddenLine"),
	});
	for (const { tool, card } of PORT_CARDS) toolCard(self, tool, card);
	self.contribute(Translations, messages.translations);
});
