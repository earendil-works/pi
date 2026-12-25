// The test carrier's page facet (test code): both machine kinds registered on the page, their Settings the parts other
// plugins add to every machine's, as This device's are.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ComputerIcon, type ThingSettingsProps, thingPage } from "@earendil-works/pi-roam/v1/web";
import { MachineSettingsExtras } from "@earendil-works/pi-roam/v1/web/environments";
import { Bare, Box } from "./contract.ts";
import { testPortsPlugin } from "./plugin.ts";

const messages = testPortsPlugin.messages({ en: { box: "Box", bare: "Bare machine" } });

export default defineFacet((_host, self) => {
	const page = { icon: ComputerIcon, views: [], configuration: true } as const;
	thingPage(self, Box, { ...page, title: messages.message("box"), settings: { component: BoxSettings } });
	thingPage(self, Bare, { ...page, title: messages.message("bare"), settings: { component: BareSettings } });
	self.contribute(Translations, messages.translations);
});

function BoxSettings({ workspace, thing, readOnly }: ThingSettingsProps<typeof Box>) {
	return <MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />;
}

function BareSettings({ workspace, thing, readOnly }: ThingSettingsProps<typeof Bare>) {
	return <MachineSettingsExtras machine={thing} readOnly={readOnly} workspace={workspace} />;
}
