// Contributes German texts for the built-in plugins; their own catalogs remain untouched.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { catalogs } from "./catalogs.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, catalogs);
});
