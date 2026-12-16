// The home plugin's web facet (target §21, "Home"): the home app and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { AppsIcon, appView } from "@earendil-works/p4/v1/web";
import { HomeApp } from "./contract.ts";
import { HomeAppView } from "./home-app.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	appView(self, { id: HomeApp, title: messages.message("app"), icon: AppsIcon, component: HomeAppView });
	self.contribute(Translations, messages.translations);
});
