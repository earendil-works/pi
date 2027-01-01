// The environments plugin's web facet: This device's look and Settings part, and the machine interface's page parts.
// The interface's owner gives the face of every machine kind's Settings: no Share.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	BuildIcon,
	Components,
	ComputerIcon,
	componentOf,
	interfaceHeading,
	type ThingSettingsProps,
	thingPage,
} from "@earendil-works/pi-roam/v1/web";
import { Machine, ThisDevice } from "./contract.ts";
import { MachineSettingsExtras } from "./contract.web.ts";
import {
	composeMachineSettingsParts,
	MachineSettingsExtrasView,
	MachineSettingsParts,
} from "./machine-settings-parts.ts";
import { messages } from "./messages.ts";

export default defineFacet((host, self) => {
	host.serve(MachineSettingsParts, { compose: composeMachineSettingsParts });
	self.contribute(Components, [componentOf(MachineSettingsExtras, MachineSettingsExtrasView)]);
	// A machine is configuration: shared through its place, never on its own (no Share on its face, no invite to it).
	interfaceHeading(self, Machine, { title: messages.message("machines"), icon: BuildIcon, face: { share: false } });
	thingPage(self, ThisDevice, {
		title: messages.message("thisDevice"),
		icon: ComputerIcon,
		views: [],
		configuration: true,
		settings: { component: ThisDeviceSettings },
	});
	self.contribute(Translations, messages.translations);
});

/** This device's Settings part: only what other plugins add to every machine's. */
function ThisDeviceSettings({ workspace, thing, readOnly }: ThingSettingsProps<typeof ThisDevice>) {
	return <MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />;
}
