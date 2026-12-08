// The box machine's page facet (test code): its catalog, so a page that draws a box's ticks (the invite sheet's
// preview) names Edit.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { boxMachinePlugin } from "./plugin.ts";

/** The fixture's texts. */
const messages = boxMachinePlugin.messages({ en: { edit: "Edit" } });

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});
