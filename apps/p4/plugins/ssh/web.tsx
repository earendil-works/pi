// The ssh plugin's web facet: the SSH host's look, its Make step and Settings part, and the plugin's texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { ComputerIcon, thingPage } from "@earendil-works/p4/v1/web";
import { SshHost } from "./contract.ts";
import { messages } from "./messages.ts";
import { SshHostMake } from "./ssh-host-make.tsx";
import { SshHostSettings } from "./ssh-host-settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, SshHost, {
		title: messages.message("sshHost"),
		icon: ComputerIcon,
		views: [],
		configuration: true,
		make: { component: SshHostMake },
		settings: { component: SshHostSettings },
	});
	self.contribute(Translations, messages.translations);
});
