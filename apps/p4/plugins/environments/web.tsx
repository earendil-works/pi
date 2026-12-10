// The environments plugin's web facet: the add dialog's heading of the machines' group (the interface's owner gives
// it), This device's look (its title and icon, in a place's Settings and its own Settings view) and its Settings part
// (no data of its own: the parts other plugins add to every machine's Settings, `MachineSettingsExtras`), the registry
// of those parts, the coding app's Machines settings section, and the plugin's texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	BuildIcon,
	ComputerIcon,
	interfaceHeading,
	pluginTitle,
	type ThingSettingsProps,
	thingPage,
} from "@earendil-works/p4/v1/web";
import { MachineV1, ThisDevice } from "./contract.ts";
import { composeMachineSettingsParts, MachineSettingsExtras, MachineSettingsParts } from "./machine-settings-parts.ts";
import { messages } from "./messages.ts";
import { environmentsPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	host.serve(MachineSettingsParts, { compose: composeMachineSettingsParts });
	pluginTitle(self, { plugin: environmentsPlugin.name, title: messages.message("plugin"), Icon: ComputerIcon });
	interfaceHeading(self, MachineV1, { title: messages.message("machines"), Icon: BuildIcon });
	thingPage(self, ThisDevice, {
		title: messages.message("thisDevice"),
		Icon: ComputerIcon,
		views: [],
		Settings: ThisDeviceSettings,
	});
	self.contribute(Translations, messages.translations);
});

/** This device's Settings part: only what other plugins add to every machine's. */
function ThisDeviceSettings({ workspace, thing, readOnly }: ThingSettingsProps<typeof ThisDevice>) {
	return <MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />;
}
