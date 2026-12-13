// The Radius plugin's web contract (`@earendil-works/p4/v1/web/radius`, target §18): the component it offers others, as
// a token; its implementation comes with the plugin's web facet (`Components`). `RadiusSetup`: the owner's guided
// sign-in of the Pi to Radius, step by step (the home app shows it first; a first-run screen may embed it).

import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component token. */
const radiusWeb = plugin("pi.radius");

/** The owner's Radius card: sign in, then reach the Pi from anywhere, then its page at Radius; nothing for anyone else. */
export const RadiusSetup = radiusWeb.component<Record<never, never>>("setup");
