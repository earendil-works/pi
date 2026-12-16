// The sign-in plugin on the page: its texts, so a page names a sign-in's provider in the reader's language (the
// person's own modal route's "Owner link", `MySignIn.via`). A provider of another plugin brings its own title's texts
// to the page too.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});
