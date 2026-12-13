// Auth's own names, which its server facet and its page share: not its public API (its contract files), so no other
// plugin imports them.

import { authPlugin } from "./plugin.ts";

/**
 * The route a person's page starts a sign-in for no thing through (`POST`, body `{ flow, method }`), over HTTP so the
 * server learns the page's origin from Chord's admission: what the attempt's redirect catcher returns the browser to.
 */
export const START_PATH = authPlugin.route("start");

/** The route the browser comes back to from a provider's sign-in page (`GET`, public): the redirect catcher's. */
export const CALLBACK_PATH = authPlugin.route("callback");
