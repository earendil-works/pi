// The mention kind probe on the page: cards in the composer's "Things here", with their kind's title.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon, thingMention } from "@earendil-works/p4/v1/web";
import { CardKind, messages } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingMention(self, CardKind, { title: messages.message("cards"), Icon: DescriptionIcon });
	self.contribute(Translations, messages.translations);
});
