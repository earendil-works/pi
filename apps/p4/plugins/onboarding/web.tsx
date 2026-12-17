// The onboarding plugin's web facet: its app, drawn at home and not listed (Show me around opens it), Show me around
// (the `ShowAround` token's chip, the chip under the returning Home's welcome and the first chip under a new session's
// composer), its way through Home's Craft an app (the craft track on a new Pi), and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { AutoAwesomeIcon, appView, Components, componentOf } from "@earendil-works/p4/v1/web";
import { homePart } from "@earendil-works/p4/v1/web/home";
import { composerPart } from "@earendil-works/p4/v1/web/transcript";
import { OnboardingApp } from "./contract.ts";
import { ShowAround } from "./contract.web.ts";
import { CraftTrackWay } from "./craft-way.tsx";
import { messages } from "./messages.ts";
import { OnboardingAppView } from "./onboarding-app.tsx";
import { onboardingRoute } from "./onboarding-route.ts";
import { onboardingPlugin } from "./plugin.ts";
import { ShowAroundChip, ShowAroundHome, ShowAroundPart } from "./show-around.tsx";

export default defineFacet((_host, self) => {
	appView(self, {
		id: OnboardingApp,
		title: messages.message("app"),
		icon: AutoAwesomeIcon,
		component: OnboardingAppView,
		route: onboardingRoute,
		listed: false,
	});
	composerPart(self, { slot: "below", part: onboardingPlugin.id("show-around"), button: ShowAroundPart });
	homePart(self, { slot: "welcome", part: onboardingPlugin.id("show-around"), component: ShowAroundHome });
	homePart(self, { slot: "craft", part: onboardingPlugin.id("craft-track"), way: CraftTrackWay });
	self.contribute(Components, [componentOf(ShowAround, ShowAroundChip)]);
	self.contribute(Translations, messages.translations);
});
