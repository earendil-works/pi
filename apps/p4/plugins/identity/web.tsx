// The identity plugin's web facet: its title and icon on the Plugins page, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { InfoIcon, pluginTitle } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { identityPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: identityPlugin.name, title: messages.message("plugin"), icon: InfoIcon });
	self.contribute(Translations, messages.translations);
});
