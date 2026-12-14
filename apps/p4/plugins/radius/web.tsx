// The Radius plugin's web facet: the Radius thing's look (Radius's cloud; no view of its own: its Settings part,
// `account-settings.tsx`, is the Pi's Radius connection, the owner's machines and the switches), the Radius machine's
// look (a computer, as every machine; no make form: the sync makes them; its status line and Settings part
// `machine-settings.tsx`), the component it offers others (`RadiusSetup`: Home's Radius card, `setup-card.tsx`), the
// plugin's heading in the add dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { CloudIcon, Components, ComputerIcon, componentOf, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { RadiusAccountSettings } from "./account-settings.tsx";
import { RadiusAccount, RadiusMachine } from "./contract.ts";
import { RadiusSetup } from "./contract.web.ts";
import { MACHINE_READ, RadiusMachineSettings, RadiusMachineStatus } from "./machine-settings.tsx";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";
import { RadiusSetupCard } from "./setup-card.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: radiusPlugin.name, title: messages.message("plugin"), icon: CloudIcon });
	thingPage(self, RadiusAccount, {
		title: messages.message("accountTitle"),
		icon: CloudIcon,
		views: [],
		configuration: true,
		settings: { component: RadiusAccountSettings },
	});
	// A machine: the computer every machine shows (This device, SSH hosts), not Radius's cloud.
	thingPage(self, RadiusMachine, {
		title: messages.message("radiusMachine"),
		icon: ComputerIcon,
		views: [],
		configuration: true,
		settings: { component: RadiusMachineSettings, read: MACHINE_READ },
		status: { component: RadiusMachineStatus, read: MACHINE_READ },
	});
	self.contribute(Components, [componentOf(RadiusSetup, RadiusSetupCard)]);
	self.contribute(Translations, messages.translations);
});
