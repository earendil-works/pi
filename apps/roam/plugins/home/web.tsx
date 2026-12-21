// The home plugin's web facet (target §21, "Home"): the home app, its texts, Home's look for other pages (the
// components of `contract.web.ts`'s tokens), and the other plugins' parts of Home (`HomeParts`).

import { collectedByKey, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AppsIcon, appView, Components } from "@earendil-works/pi-roam/v1/web";
import { HomeApp } from "./contract.ts";
import { HomeParts } from "./contract.web.ts";
import { HomeAppView } from "./home-app.tsx";
import { HOME_COMPONENTS } from "./home-components.ts";
import { messages } from "./messages.ts";

export default defineFacet((host, self) => {
	appView(self, { id: HomeApp, title: messages.message("app"), icon: AppsIcon, component: HomeAppView });
	self.contribute(Translations, messages.translations);
	self.contribute(Components, HOME_COMPONENTS);
	host.serve(HomeParts, { compose: (table, { report }) => collectedByKey(table, (part) => part.part, report) });
});
