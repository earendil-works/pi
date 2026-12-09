// The login import's web facet: the component it offers (`ImportLogins`, the owner's import card) and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf } from "@earendil-works/p4/v1/web";
import { ImportLogins } from "./contract.web.ts";
import { ImportLoginsCard } from "./import-logins.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(ImportLogins, ImportLoginsCard)]);
	self.contribute(Translations, messages.translations);
});
