// The ports plugin's web facet. Port forwards have no view: opened, their Settings face shows. The plugin's texts are
// given so the ticks are labelled in words.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, SettingsEthernetIcon, thingPage } from "@earendil-works/p4/v1/web";
import { toolCard } from "@earendil-works/p4/v1/web/transcript";
import { PortsKind } from "./contract.ts";
import { SessionPortForward, SessionPortForwardCount, SessionPortForwards } from "./contract.web.ts";
import {
	ForwardsSettings,
	SessionPortForwardCountView,
	SessionPortForwardsView,
	SessionPortForwardView,
} from "./forwards-settings.tsx";
import { messages } from "./messages.ts";
import { PORT_CARDS } from "./tool-cards.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, PortsKind, {
		title: messages.message("kindTitle"),
		icon: SettingsEthernetIcon,
		views: [],
		configuration: true,
		settings: { component: ForwardsSettings },
		hiddenLine: messages.message("hiddenLine"),
	});
	self.contribute(Components, [
		componentOf(SessionPortForwards, SessionPortForwardsView),
		componentOf(SessionPortForward, SessionPortForwardView),
		componentOf(SessionPortForwardCount, SessionPortForwardCountView),
	]);
	for (const { tool, card } of PORT_CARDS) toolCard(self, tool, card);
	self.contribute(Translations, messages.translations);
});
