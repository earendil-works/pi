// The prompt plugin's web facet: its kinds' page entries (each its title and icon, no view of its own, and its Settings
// part, which the coding app's settings screen and the base's Settings show: the instructions' text, the AGENTS.md
// files' note and switches; the AGENTS.md files' make step, prefilled from above), the plugin's heading in the add
// dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon, EditSquareIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { AgentsFilesMake, AgentsFilesSettings } from "./agents-files-form.tsx";
import { AgentsFilesKind, InstructionsKind } from "./contract.ts";
import { InstructionsSettings } from "./instructions-settings.tsx";
import { messages } from "./messages.ts";
import { promptPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: promptPlugin.name, title: messages.message("plugin"), Icon: EditSquareIcon });
	thingPage(self, InstructionsKind, {
		title: messages.message("kindTitle"),
		Icon: EditSquareIcon,
		views: [],
		Settings: InstructionsSettings,
	});
	thingPage(self, AgentsFilesKind, {
		title: messages.message("agentsFilesTitle"),
		Icon: DescriptionIcon,
		views: [],
		Make: AgentsFilesMake,
		Settings: AgentsFilesSettings,
	});
	self.contribute(Translations, messages.translations);
});
