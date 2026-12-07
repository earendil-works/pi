// The tools plugin's web facet: the coding tools' look (their title and icon, in lists, Settings and Super Admin's
// tree; no view: opened, their Settings face shows), their Settings part and their make step (`switches.tsx`), and the plugin's texts, so Who may labels the ticks
// in words. The tool cards come with ERNDL-1278.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { BuildIcon, thingPage } from "@earendil-works/p4/v1/web";
import { CodingToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { CodingToolsMake, CodingToolsSettings } from "./switches.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, CodingToolsKind, {
		title: messages.message("kindTitle"),
		Icon: BuildIcon,
		views: [],
		Make: CodingToolsMake,
		Settings: CodingToolsSettings,
	});
	self.contribute(Translations, messages.translations);
});
