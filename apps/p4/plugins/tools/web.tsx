// The tools plugin's web facet: the coding tools' look (their title and icon, in lists, Settings and Super Admin's
// tree; no view: opened, their Settings face shows), their Settings part and their make step (`switches.tsx`), the
// plugin's texts, so the ticks are labelled in words; the coding app's Tools settings section (the coding tools in
// effect at each level, Change here with bash off); and the file tools' small cards (`file-cards.tsx`, a link to the
// file in the Files pane; ERNDL-1278 grows them).

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { BuildIcon, CodingSettings, thingPage, toolCard } from "@earendil-works/p4/v1/web";
import { CodingToolsKind } from "./contract.ts";
import { FILE_CARDS } from "./file-cards.tsx";
import { messages } from "./messages.ts";
import { toolsPlugin } from "./plugin.ts";
import { CodingToolsMake, CodingToolsSettings } from "./switches.tsx";

export default defineFacet((_host, self) => {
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
	for (const { tool, card } of FILE_CARDS) toolCard(self, tool, card);
	self.contribute(Translations, messages.translations);
});
