// The radius-machines plugin's web facet: the Radius machine's look (its title and icon, in What is here, the add
// dialog and its Settings view), its Make step and Settings part (`machine-make.tsx`, `machine-settings.tsx`), and the
// plugin's texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { CloudIcon, thingPage } from "@earendil-works/p4/v1/web";
import { RadiusMachine } from "./contract.ts";
import { RadiusMachineMake } from "./machine-make.tsx";
import { RadiusMachineSettings } from "./machine-settings.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, RadiusMachine, {
		title: messages.message("radiusMachine"),
		Icon: CloudIcon,
		views: [],
		Make: RadiusMachineMake,
		Settings: RadiusMachineSettings,
	});
	self.contribute(Translations, messages.translations);
});
