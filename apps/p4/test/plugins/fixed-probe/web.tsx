// The fixed things' page fixtures on the page: the crew's look with its fixed things' line, the bare workspace's
// without one, and the fixtures' texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { FolderIcon, workspacePage } from "@earendil-works/p4/v1/web";
import { Bare, Crew, label } from "./contract.ts";
import { fixedProbePlugin } from "./plugin.ts";

/** The fixtures' texts. */
const messages = fixedProbePlugin.messages({
	en: {
		use: "Use",
		crew: "Crew",
		bare: "Bare",
		fixedInCrew: "Part of this crew: it can't be removed, moved or linked elsewhere.",
	},
});

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	workspacePage(self, Crew, { title: label("crew"), Icon: FolderIcon, fixedLine: label("fixedInCrew") });
	workspacePage(self, Bare, { title: label("bare"), Icon: FolderIcon });
});
