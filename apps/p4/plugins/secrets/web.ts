// The secrets plugin's page facet contributes its person-facing error translations.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});
