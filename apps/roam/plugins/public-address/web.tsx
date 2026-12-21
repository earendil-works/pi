// The public address on the page: its kind's title and icon, its Settings part, and its offer of a host name where a
// link would work only on this device (`PublicAddressParts`). It has no view of its own: a press opens its Settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { PublicIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { PublicAddressParts } from "@earendil-works/pi-roam/v1/web/things";
import { HostNameOffer } from "./address-parts.tsx";
import { AddressSettings, SETTINGS_READ } from "./address-settings.tsx";
import { PublicAddressKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { publicAddressPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	thingPage(self, PublicAddressKind, {
		title: messages.message("kindTitle"),
		icon: PublicIcon,
		views: [],
		configuration: true,
		settings: { component: AddressSettings, read: SETTINGS_READ },
	});
	self.contribute(PublicAddressParts, [
		{ slot: "invite", part: publicAddressPlugin.id("invite-offer"), order: 20, component: HostNameOffer },
		{ slot: "device", part: publicAddressPlugin.id("device-offer"), order: 20, component: HostNameOffer },
	]);
	self.contribute(Translations, messages.translations);
});
