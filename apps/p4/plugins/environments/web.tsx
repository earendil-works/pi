// The environments plugin's web facet: the add dialog's heading of the machines' group (the interface's owner gives
// it), This device's look (its title and icon, in What is here, Super Admin's tree and its Settings view), and the
// plugin's texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { BuildIcon, ComputerIcon, interfaceHeading, thingPage } from "@earendil-works/p4/v1/web";
import { MachineV1, ThisDevice } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	interfaceHeading(self, MachineV1, { title: messages.message("machines"), Icon: BuildIcon });
	thingPage(self, ThisDevice, { title: messages.message("thisDevice"), Icon: ComputerIcon, views: [] });
	self.contribute(Translations, messages.translations);
});
