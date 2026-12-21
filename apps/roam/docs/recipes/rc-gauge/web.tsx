// The gauge plugin on the page: the interface group's heading (the owner's), the manual meter registered.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { BuildIcon, interfaceHeading, thingPage } from "@earendil-works/pi-roam/v1/web";
import { ManualMeter, MeterV1 } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	interfaceHeading(self, MeterV1, { title: messages.message("meter"), icon: BuildIcon });
	thingPage(self, ManualMeter, { title: messages.message("manual"), icon: BuildIcon, views: [], configuration: true });
	self.contribute(Translations, messages.translations);
});
