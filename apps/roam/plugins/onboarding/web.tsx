// The onboarding plugin's web facet: its app, drawn at home and not listed (Show me around opens it), Show me around
// (the `ShowAround` token's chip, the first chip under a new session's composer, and Home's tile beside Coding), the
// tour's commands (End the tour, `EndTour`, Escape; Next step and Previous step, `NextStep` and `PreviousStep`,
// the arrows), and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AutoAwesomeIcon, appView, Components, command, componentOf } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { OnboardingApp } from "./contract.ts";
import { ShowAround } from "./contract.web.ts";
import { EndTour, NextStep, PreviousStep } from "./frame.tsx";
import { messages } from "./messages.ts";
import { OnboardingAppView } from "./onboarding-app.tsx";
import { onboardingRoute } from "./onboarding-route.ts";
import { onboardingPlugin } from "./plugin.ts";
import { ShowAroundChip, ShowAroundPart, ShowAroundTile } from "./show-around.tsx";

export default defineFacet((_host, self) => {
	appView(self, {
		id: OnboardingApp,
		title: messages.message("app"),
		icon: AutoAwesomeIcon,
		component: OnboardingAppView,
		route: onboardingRoute,
		listed: false,
		// No title bar over the tour: its own bar (frame.tsx) has Close. Shown where the tour can't go (`Away`).
		chrome: "app",
	});
	composerPart(self, { slot: "below", part: onboardingPlugin.id("show-around"), component: ShowAroundPart });
	homePart(self, { slot: "tile", part: onboardingPlugin.id("show-around"), component: ShowAroundTile });
	command(self, EndTour);
	command(self, NextStep);
	command(self, PreviousStep);
	self.contribute(Components, [componentOf(ShowAround, ShowAroundChip)]);
	self.contribute(Translations, messages.translations);
});
