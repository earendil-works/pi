// The home plugin's web facet (target §21, "Home"): the home app, a global app (`appView` with no root) drawing the
// launcher (`HomeAppView`), and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { AppsIcon, appView, pluginTitle } from "@earendil-works/p4/v1/web";
import { HomeApp } from "./contract.ts";
import { HomeAppView } from "./home-app.tsx";
import { messages } from "./messages.ts";
import { homePlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: homePlugin.name, title: messages.message("plugin"), icon: AppsIcon });
	appView(self, { id: HomeApp, title: messages.message("app"), icon: AppsIcon, component: HomeAppView });
	self.contribute(Translations, messages.translations);
});
