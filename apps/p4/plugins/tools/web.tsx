// The tools plugin's web facet: the coding tools' look (their title and icon, in lists, Settings and Super Admin's
// tree; no view: opened, their Settings face shows), their Settings part and their make step (`switches.tsx`), and the
// plugin's texts, so the ticks are labelled in words; the coding app's Tools settings section (the coding tools in
// effect at each level, Change here with bash off). The tool cards come with ERNDL-1278.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { BuildIcon, CodingSettings, pluginTitle, TerminalIcon, thingPage } from "@earendil-works/p4/v1/web";
import { CodingToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { toolsPlugin } from "./plugin.ts";
import { CodingToolsMake, CodingToolsSettings } from "./switches.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: toolsPlugin.name, title: messages.message("plugin"), Icon: TerminalIcon });
	thingPage(self, CodingToolsKind, {
		title: messages.message("kindTitle"),
		Icon: BuildIcon,
		views: [],
		Make: CodingToolsMake,
		Settings: CodingToolsSettings,
	});
	self.contribute(CodingSettings, [
		{
			id: toolsPlugin.id("tools"),
			title: messages.message("toolsSection"),
			description: messages.message("toolsLine"),
			order: 20,
			levels: ["root", "place", "session"],
			type: "kind",
			kind: CodingToolsKind,
		},
	]);
	self.contribute(Translations, messages.translations);
});
