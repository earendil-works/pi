// Where others reach this Pi (`PublicOrigin`, target §10): the origin of its best public address (a relay's, else a
// host name's; none without one), for a page's links handed to someone else (Copy link); and each kind's own, for what
// only one kind carries (a device link opens at the host name, never through a relay). Data only: every host imports
// it.

import { nul, Server, str, union } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

/**
 * This Pi's public origins, live, as `PublicAddresses` names them: `origin`, its best address's (`null`: none, the
 * page's own is the address); `relay`, the relay's (`null`: none); `host`, its host name's (`null`: none). One object
 * for every holder, the server's.
 */
// 2: `relay` and `host`.
export const PublicOrigin = thingsPlugin.remote("public-origin", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	state: { origin: union([str(), nul()]), relay: union([str(), nul()]), host: union([str(), nul()]) },
});
