// The tour plugin's web facet: the tour (an app reached only by "Show me around"), "Show me around" under every
// composer and the texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { AutoAwesomeIcon, appView } from "@earendil-works/p4/v1/web";
import { composerPart } from "@earendil-works/p4/v1/web/transcript";
import { TourApp } from "./contract.ts";
import { messages } from "./messages.ts";
import { tourPlugin } from "./plugin.ts";
import { ShowAround } from "./show-around.tsx";
import { TourAppView, tourRoute } from "./tour.tsx";

export default defineFacet((_host, self) => {
	appView(self, {
		id: TourApp,
		title: messages.message("tour"),
		icon: AutoAwesomeIcon,
		component: TourAppView,
		route: tourRoute,
		listed: false,
	});
	// Under every composer, the start screen's too: the way to the onboarding session, until the owner went there once.
	composerPart(self, { slot: "footer", part: tourPlugin.id("show-around"), button: ShowAround });
	self.contribute(Translations, messages.translations);
});
