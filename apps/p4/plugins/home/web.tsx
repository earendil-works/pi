// The home plugin's web facet (target §21, "Home"): the home app, its texts, and Home's look for other pages (the
// components of `contract.web.ts`'s tokens).

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { AppsIcon, appView, Components } from "@earendil-works/p4/v1/web";
import { HomeApp } from "./contract.ts";
import { HomeAppView } from "./home-app.tsx";
import { HOME_COMPONENTS } from "./home-components.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	appView(self, { id: HomeApp, title: messages.message("app"), icon: AppsIcon, component: HomeAppView });
	self.contribute(Translations, messages.translations);
	self.contribute(Components, HOME_COMPONENTS);
});
