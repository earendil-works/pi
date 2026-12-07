// The prompt plugin's web facet: the instructions kind's page entry (its title and icon, no view of its own, its
// Settings part, which the coding app's settings screen and the base's Settings show), the plugin's heading in the add
// dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { EditSquareIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { InstructionsKind } from "./contract.ts";
import { InstructionsSettings } from "./instructions-settings.tsx";
import { messages } from "./messages.ts";
import { promptPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: promptPlugin.name, title: messages.message("plugin"), Icon: EditSquareIcon });
	thingPage(self, InstructionsKind, {
		title: messages.message("kindTitle"),
		Icon: EditSquareIcon,
		views: [],
		Settings: InstructionsSettings,
	});
	self.contribute(Translations, messages.translations);
});
