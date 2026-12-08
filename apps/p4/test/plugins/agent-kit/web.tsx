// The agent kit's page facet (test code): its catalog (Share names the Operator role and the Run tick by it) and the
// kit's title, with no view (it opens in its Settings face).

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon, thingPage } from "@earendil-works/p4/v1/web";
import { KitKind } from "./contract.ts";
import { agentKitPlugin } from "./plugin.ts";

/** The fixture's texts. */
const messages = agentKitPlugin.messages({ en: { operator: "Operator", run: "Run", kit: "Kit" } });

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, KitKind, { title: messages.message("kit"), Icon: DescriptionIcon, views: [] });
});
