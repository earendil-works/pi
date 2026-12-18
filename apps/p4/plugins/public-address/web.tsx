// The public address on the page: its kind's title and icon, and its Settings part. It has no view of its own: a press
// opens its Settings.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { PublicIcon, thingPage } from "@earendil-works/p4/v1/web";
import { AddressSettings, SETTINGS_READ } from "./address-settings.tsx";
import { PublicAddressKind } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, PublicAddressKind, {
		title: messages.message("kindTitle"),
		icon: PublicIcon,
		views: [],
		configuration: true,
		settings: { component: AddressSettings, read: SETTINGS_READ },
	});
	self.contribute(Translations, messages.translations);
});
