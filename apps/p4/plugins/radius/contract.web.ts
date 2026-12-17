// The Radius plugin's web contract (`@earendil-works/p4/v1/web/radius`, target §18): the component it offers others, as
// a token; its implementation comes with the plugin's web facet (`Components`).

import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component token. */
const radiusWeb = plugin("pi.radius");

/**
 * Radius's symbol (`radius-symbol.tsx`), decorative (its name stands beside it), in the page's four logo tokens, at the
 * place's `--provider-mark-size`, else the icon size: the brand only this plugin supplies, which the providers' marks
 * draw for pi-ai's built-in provider type `radius` (absent with this plugin off: they draw its letter or the brain
 * icon instead).
 */
export const RadiusMark = radiusWeb.component<Record<never, never>>("mark");
