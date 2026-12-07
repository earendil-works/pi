// The tools plugin's web facet: the coding tools' look (their title and icon, in the management listing and Super
// Admin's tree; no views and no Settings part: nobody is let in on them as a person, so their tab shows Who may only)
// and the plugin's texts, so Who may labels the ticks in words. The tool cards come with ERNDL-1278.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { BuildIcon, thingPage } from "@earendil-works/p4/v1/web";
import { CodingToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, CodingToolsKind, { title: messages.message("kindTitle"), Icon: BuildIcon, views: [] });
	self.contribute(Translations, messages.translations);
});
