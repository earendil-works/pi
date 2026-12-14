// The Radius plugin's web facet: the looks of the Radius thing, machines and models, and Home's card (`RadiusSetup`).
// Machines and models have no make form: the sync and the plugin make them.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	CloudIcon,
	Components,
	ComputerIcon,
	componentOf,
	KeyIcon,
	pluginTitle,
	thingPage,
} from "@earendil-works/p4/v1/web";
import { RadiusAccountSettings } from "./account-settings.tsx";
import { RadiusAccount, RadiusMachine, RadiusModels } from "./contract.ts";
import { RadiusSetup } from "./contract.web.ts";
import { MACHINE_READ, RadiusMachineSettings, RadiusMachineStatus } from "./machine-settings.tsx";
import { messages } from "./messages.ts";
import { RadiusModelsSettings, RadiusModelsStatus, SETTINGS_READ, STATUS_READ } from "./models-settings.tsx";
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
	// A model provider: the key every model provider shows.
	thingPage(self, RadiusModels, {
		title: messages.message("modelsTitle"),
		icon: KeyIcon,
		views: [],
		settings: { component: RadiusModelsSettings, read: SETTINGS_READ },
		status: { component: RadiusModelsStatus, read: STATUS_READ },
	});
	self.contribute(Components, [componentOf(RadiusSetup, RadiusSetupCard)]);
	self.contribute(Translations, messages.translations);
});
