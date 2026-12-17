// Where others reach this Pi (`PublicOrigin`, target §10): the origin a plugin that relays the Pi names (none without
// one), for a page's links handed to someone else (Copy link). Data only: every host imports it.

import { nul, Server, str, union } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

/**
 * This Pi's public origin (`null`: none, the page's own is the address), live, as `PublicAddresses` names it: one object
 * for every holder, the server's.
 */
export const PublicOrigin = thingsPlugin.remote("public-origin", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { origin: union([str(), nul()]) },
});
