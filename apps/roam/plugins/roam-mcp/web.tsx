// A personal section under Sign-ins and security, only while this plugin is on.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { LanIcon } from "@earendil-works/pi-roam/v1/web";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { ConnectedAppsSection } from "./connected-apps.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	preferenceSection(self, {
		name: "connected-apps",
		group: "security",
		title: messages.message("connectedApps"),
		icon: LanIcon,
		component: ConnectedAppsSection,
	});
	self.contribute(Translations, messages.translations);
});
