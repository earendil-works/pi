// The Radius plugin's web contract (`@earendil-works/p4/v1/web/radius`, target §18): the component it offers others, as
// a token; its implementation comes with the plugin's web facet (`Components`).

import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component token. */
const radiusWeb = plugin("pi.radius");

/**
 * The owner's Radius card: sign in, then reach the Pi from anywhere, then its page at Radius; nothing for anyone else.
 * Its card draws no padding: the drawer's box pads it (Home's setup boxes).
 */
export const RadiusSetup = radiusWeb.component<Record<never, never>>("setup");
