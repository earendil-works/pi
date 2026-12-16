// The onboarding plugin's web contract (`@earendil-works/p4/v1/web/onboarding`): its component, as a token. Its
// implementation comes with the plugin's web facet (`Components`).

import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component token. */
const onboardingWeb = plugin("pi.onboarding");

/** The owner's two ways to start: a coding onboarding session, or the app building guide; nothing for anyone else. */
export const OnboardingPaths = onboardingWeb.component<Record<never, never>>("paths");
