// The fixed things' page fixtures on the page: the crew's look with its fixed things' line, the bare workspace's
// without one, the helpers' look (configuration), and the fixtures' texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { FolderIcon, SmartToyIcon, thingPage, workspacePage } from "@earendil-works/pi-roam/v1/web";
import { Bare, Crew, HelpersKind, label } from "./contract.ts";
import { fixedProbePlugin } from "./plugin.ts";

/** The fixtures' texts. */
const messages = fixedProbePlugin.messages({
	en: {
		use: "Use",
		assist: "Assist",
		helpers: "Helpers",
		crew: "Crew",
		bare: "Bare",
		fixedInCrew: "Part of this crew: it can't be removed or moved.",
	},
});

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	workspacePage(self, Crew, { title: label("crew"), icon: FolderIcon, fixedLine: label("fixedInCrew") });
	workspacePage(self, Bare, { title: label("bare"), icon: FolderIcon });
	thingPage(self, HelpersKind, { title: label("helpers"), icon: SmartToyIcon, views: [], configuration: true });
});
