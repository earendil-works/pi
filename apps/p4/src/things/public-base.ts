// Where others reach this Pi (`PublicBase`, target §10): where a copied address starts at its best public address (a
// relay's page of the Pi, else a host name's origin; none without one), for a page's links handed to someone else (Copy
// link); and its host name's origin, where a link that must not pass a relay opens (a device link). Data only: every
// host imports it.

import { nul, Server, str, union } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

/**
 * This Pi's public addresses, live, as `PublicAddresses` names them: `base`, where a copied address of a page starts at
 * the best one, the page's path after it (`null`: none, the page's own origin is the start); `host`, its host name's
 * origin (`null`: none). One object for every holder, the server's.
 */
// `PublicOrigin` before: an `origin` field, which a relay's page of the Pi, under a path, is not.
export const PublicBase = thingsPlugin.remote("public-base", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { base: union([str(), nul()]), host: union([str(), nul()]) },
});
