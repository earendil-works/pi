// The Radius plugin's web facet: the Radius thing's look (Radius's cloud; no view of its own: its Settings part,
// `account-settings.tsx`, is the Pi's Radius sign-in, the owner's machines and the models switch), the Radius
// machine's look (a computer, as every machine; no make form: the sync makes them; its status line and Settings part
// `machine-settings.tsx`), the Radius model provider's look (a key, as every model provider; no make form: it has no
// sign-in of its own; its Settings part `model-provider-settings.tsx`), the plugin's heading in the add dialog, and its
// texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { CloudIcon, ComputerIcon, KeyIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { RadiusAccountSettings } from "./account-settings.tsx";
import { RadiusAccount, RadiusMachine, RadiusModelProvider } from "./contract.ts";
import { MACHINE_READ, RadiusMachineSettings, RadiusMachineStatus } from "./machine-settings.tsx";
import { messages } from "./messages.ts";
import { PROVIDER_READ, RadiusModelProviderSettings, RadiusModelProviderStatus } from "./model-provider-settings.tsx";
import { radiusPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: radiusPlugin.name, title: messages.message("plugin"), icon: CloudIcon });
	thingPage(self, RadiusAccount, {
		title: messages.message("accountTitle"),
		icon: CloudIcon,
		views: [],
		settings: { component: RadiusAccountSettings },
	});
	// A machine: the computer every machine shows (This device, SSH hosts), not Radius's cloud.
	thingPage(self, RadiusMachine, {
		title: messages.message("radiusMachine"),
		icon: ComputerIcon,
		views: [],
		settings: { component: RadiusMachineSettings, read: MACHINE_READ },
		status: { component: RadiusMachineStatus, read: MACHINE_READ },
	});
	// A model provider: the key every model provider shows, not Radius's cloud.
	thingPage(self, RadiusModelProvider, {
		title: messages.message("modelProviderTitle"),
		icon: KeyIcon,
		views: [],
		settings: { component: RadiusModelProviderSettings, read: PROVIDER_READ },
		status: { component: RadiusModelProviderStatus, read: PROVIDER_READ },
	});
	self.contribute(Translations, messages.translations);
});
