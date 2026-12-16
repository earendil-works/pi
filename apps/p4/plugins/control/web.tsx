// The control plugin's web facet: the cards of the agents' apply, restart and config tools (`cards.tsx`), and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { toolCard } from "@earendil-works/p4/v1/web/transcript";
import { APPLY_CARD, CONFIG_CARD, RESTART_CARD } from "./cards.tsx";
import { messages } from "./messages.ts";
import { APPLY_TOOL, CONFIG_TOOL, RESTART_TOOL } from "./tool-names.ts";

export default defineFacet((_host, self) => {
	toolCard(self, APPLY_TOOL, APPLY_CARD);
	toolCard(self, RESTART_TOOL, RESTART_CARD);
	toolCard(self, CONFIG_TOOL, CONFIG_CARD);
	self.contribute(Translations, messages.translations);
});
