// The environments plugin's web facet: the add dialog's heading of the machines' group (the interface's owner gives
// it), This device's look (its title and icon, in What is here, Super Admin's tree and its Settings view), the coding
// app's Machines settings section, and the plugin's texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	BuildIcon,
	CodingSettings,
	ComputerIcon,
	interfaceHeading,
	pluginTitle,
	thingPage,
} from "@earendil-works/p4/v1/web";
import { MachineV1, ThisDevice } from "./contract.ts";
import { messages } from "./messages.ts";
import { environmentsPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: environmentsPlugin.name, title: messages.message("plugin"), Icon: ComputerIcon });
	interfaceHeading(self, MachineV1, { title: messages.message("machines"), Icon: BuildIcon });
	thingPage(self, ThisDevice, { title: messages.message("thisDevice"), Icon: ComputerIcon, views: [] });
	self.contribute(CodingSettings, [
		{
			id: environmentsPlugin.id("machines"),
			title: messages.message("machines"),
			description: messages.message("machinesLine"),
			order: 40,
			levels: ["root", "place"],
			type: "kind",
			kind: MachineV1,
		},
	]);
	self.contribute(Translations, messages.translations);
});
