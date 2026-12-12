// The ports plugin's web facet: the port forwards' look (their title and icon, in lists and Settings; no view: opened,
// their Settings face shows), their Settings part (`forwards-settings.tsx`), and the plugin's texts, so the ticks are
// labelled in words.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { LanIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { PortsKind } from "./contract.ts";
import { ForwardsSettings } from "./forwards-settings.tsx";
import { messages } from "./messages.ts";
import { portsPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: portsPlugin.name, title: messages.message("plugin"), Icon: LanIcon });
	thingPage(self, PortsKind, {
		title: messages.message("kindTitle"),
		Icon: LanIcon,
		views: [],
		Settings: ForwardsSettings,
		hiddenLine: messages.message("hiddenLine"),
	});
	self.contribute(Translations, messages.translations);
});
