// The agent kit's page facet (test code): its catalog (Share names the Operator role and the Run tick by it) and the
// kit's title, with no view (it opens in its Settings face), Share on its face all the same.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DescriptionIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { KitKind } from "./contract.ts";
import { agentKitPlugin } from "./plugin.ts";

/** The fixture's texts. */
const messages = agentKitPlugin.messages({ en: { operator: "Operator", run: "Run", kit: "Kit" } });

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// Shared on its own though it has no view (a configuration kind's default is no Share): the Share tests' fixture.
	thingPage(self, KitKind, {
		title: messages.message("kit"),
		icon: DescriptionIcon,
		views: [],
		configuration: true,
		face: { share: true },
	});
});
