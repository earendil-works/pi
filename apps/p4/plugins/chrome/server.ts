// Registers the chrome's personal preferences on the server.

import { defineFacet } from "@earendil-works/p4/v1";
import { Preferences } from "@earendil-works/p4/v1/server";
import { Language } from "./language-preference.ts";
import { Theme } from "./preferences.ts";

export default defineFacet((_host, self) => {
	self.contribute(Preferences, [Theme, Language]);
});
