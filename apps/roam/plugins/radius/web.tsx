// The Radius plugin's web facet: the looks of the Radius connection, machines and models (Radius's symbol the icon of
// the connection and the models), its symbol for other plugins (`RadiusMark`: the providers' marks of the built-in
// `radius` type), its sign-in for another plugin's card (`RadiusSignIn`), its offer of remote access for another
// plugin's page (`RemoteAccessOffer`: the port forwards' setup), its parts where a link works only on this
// device (`PublicAddressParts`: the invite sheet's offer of remote access, the Pi's Radius address in "Sign in another
// device"), the Radius row of a person's own profile, and This device's Radius agent on This device's
// Settings (`MachineSettingsParts`). Machines and models have no make form: the sync and the plugin make them.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, ComputerIcon, componentOf, thingPage } from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsParts } from "@earendil-works/pi-roam/v1/web/environments";
import { profileRow } from "@earendil-works/pi-roam/v1/web/preferences";
import { PublicAddressParts } from "@earendil-works/pi-roam/v1/web/things";
import { RadiusAccountSettings } from "./account-settings.tsx";
import { RemoteDevicePart, RemoteOffer } from "./address-parts.tsx";
import { RadiusAccount, RadiusMachine, RadiusModels } from "./contract.ts";
import { RadiusMark, RadiusSignIn, RemoteAccessOffer } from "./contract.web.ts";
import { MACHINE_READ, RadiusMachineSettings, RadiusMachineStatus } from "./machine-settings.tsx";
import { messages } from "./messages.ts";
import { RadiusModelsSettings, RadiusModelsStatus, SETTINGS_READ, STATUS_READ } from "./models-settings.tsx";
import { radiusPlugin } from "./plugin.ts";
import { RadiusProfileRow } from "./profile-row.tsx";
import { RadiusSignInView } from "./radius-sign-in.tsx";
import { RadiusSymbol } from "./radius-symbol.tsx";
import { ThisDevicePart } from "./this-device-part.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, RadiusAccount, {
		title: messages.message("connectionTitle"),
		icon: RadiusSymbol,
		views: [],
		configuration: true,
		settings: { component: RadiusAccountSettings },
	});
	// A machine: the computer every machine shows (This device, SSH hosts), not Radius's symbol.
	thingPage(self, RadiusMachine, {
		title: messages.message("radiusMachine"),
		icon: ComputerIcon,
		views: [],
		configuration: true,
		settings: { component: RadiusMachineSettings, read: MACHINE_READ },
		status: { component: RadiusMachineStatus, read: MACHINE_READ },
	});
	// A model provider: Radius's symbol, which the providers' marks draw for it (no other plugin draws it).
	thingPage(self, RadiusModels, {
		title: messages.message("modelsTitle"),
		icon: RadiusSymbol,
		views: [],
		settings: { component: RadiusModelsSettings, read: SETTINGS_READ },
		status: { component: RadiusModelsStatus, read: STATUS_READ },
	});
	self.contribute(Components, [
		componentOf(RadiusMark, RadiusSymbol),
		componentOf(RadiusSignIn, RadiusSignInView),
		componentOf(RemoteAccessOffer, RemoteOffer),
	]);
	profileRow(self, { slot: "profile", part: radiusPlugin.id("profile"), component: RadiusProfileRow });
	self.contribute(PublicAddressParts, [
		{ slot: "invite", part: radiusPlugin.id("invite-offer"), order: 10, component: RemoteOffer },
		{ slot: "device", part: radiusPlugin.id("device-offer"), order: 10, component: RemoteDevicePart },
	]);
	self.contribute(MachineSettingsParts, [
		{ slot: "end", part: radiusPlugin.id("this-device"), component: ThisDevicePart },
	]);
	self.contribute(Translations, messages.translations);
});
