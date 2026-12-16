// The onboarding plugin's web facet: the two paths (`OnboardingPaths`, which Home draws for now), the app building
// guide (a top-level app: a Home tile and in Switch app), its place's page and the texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { appView, Components, componentOf, ShapesIcon, workspacePage } from "@earendil-works/p4/v1/web";
import { BuilderAppView } from "./builder-app.tsx";
import { BuildPlace, OnboardingApp } from "./contract.ts";
import { OnboardingPaths } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { PathsCard } from "./paths-card.tsx";

export default defineFacet((_host, self) => {
	appView(self, {
		id: OnboardingApp,
		title: messages.message("app"),
		icon: ShapesIcon,
		component: BuilderAppView,
	});
	workspacePage(self, BuildPlace, { title: messages.message("place"), icon: ShapesIcon });
	self.contribute(Components, [componentOf(OnboardingPaths, PathsCard)]);
	self.contribute(Translations, messages.translations);
});
