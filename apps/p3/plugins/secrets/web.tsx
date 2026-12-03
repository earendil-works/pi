// The secrets plugin on the page: translations for user-facing failures.

import { defineFacet, Translations } from "@earendil-works/p3/v1";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});
