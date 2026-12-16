// Contributes German texts for the built-in plugins: their catalogs (their own remain untouched) and their titles and
// descriptions as the page shows plugins (`PluginTexts`).

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { PluginTexts } from "@earendil-works/p4/v1/web";
import { pluginTexts } from "./catalogs/plugins.ts";
import { catalogs } from "./catalogs.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, catalogs);
	self.contribute(PluginTexts, [pluginTexts]);
});
