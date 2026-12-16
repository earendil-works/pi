// The tour plugin's contract (`@earendil-works/p4/v1/onboarding-tour`): the tour's name for the page. Data only: every
// facet imports it.

import { tourPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/**
 * The tour, "Build your Pi" (`pi.onboarding-tour.tour`): an app drawn at the onboarding session, which "Show me around"
 * opens. Not listed: no tile, not in Switch app or Opens with.
 */
export const TourApp = tourPlugin.app("tour");
