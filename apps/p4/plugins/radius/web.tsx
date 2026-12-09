// The Radius plugin's web facet: the Radius thing's look (its title and icon, no view of its own: its Settings part,
// `account-settings.tsx`, is the Pi's Radius sign-in and the owner's machines), the Radius machine's look (no make
// form: the sync makes them; its status line and Settings part `machine-settings.tsx`), the Radius model provider's look (no make
// form: it has no sign-in of its own), the plugin's heading in the add dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { CloudIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { RadiusAccountSettings } from "./account-settings.tsx";
import { RadiusAccount, RadiusMachine, RadiusModelProvider } from "./contract.ts";
import { RadiusMachineSettings, RadiusMachineStatus } from "./machine-settings.tsx";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: radiusPlugin.name, title: messages.message("plugin"), Icon: CloudIcon });
	thingPage(self, RadiusAccount, {
		title: messages.message("accountTitle"),
		Icon: CloudIcon,
		views: [],
		Settings: RadiusAccountSettings,
	});
	thingPage(self, RadiusMachine, {
		title: messages.message("radiusMachine"),
		Icon: CloudIcon,
		views: [],
		Settings: RadiusMachineSettings,
		Status: RadiusMachineStatus,
	});
	thingPage(self, RadiusModelProvider, {
		title: messages.message("modelProviderTitle"),
		Icon: CloudIcon,
		views: [],
	});
	self.contribute(Translations, messages.translations);
});
