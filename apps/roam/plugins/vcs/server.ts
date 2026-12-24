// The version control plugin on the server: the backends' registry, the comments' store, emptied of a session deleted
// for good (`SessionRemoved`), and `Vcs`.

import { collectedByKey, defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { type VcsBackend, VcsBackends } from "./contract.server.ts";
import { REVIEW_SWITCHES, ReviewToolsKind } from "./contract.ts";
import { vcsPlugin } from "./plugin.ts";
import { CommentsStore, serveStore } from "./store.ts";
import { serveVcs } from "./vcs-object.ts";

/** The review tools' switches, a value per thing (`switchesValue`). */
const ReviewSwitches = vcsPlugin.thingValue(ReviewToolsKind, "switches", switchesValue(REVIEW_SWITCHES));

// The review tools kind's switches are the harness's (`serveToolSwitches`).
export default defineFacet((host, self) => {
	serveToolSwitches(host, ReviewToolsKind, REVIEW_SWITCHES, ReviewSwitches);
	host.serve(VcsBackends, {
		compose: (table, { report }) => collectedByKey<VcsBackend>(table, (backend) => backend.name, report),
	});
	serveStore(host);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(CommentsStore, {})).clear({ session }, ctx);
	});
	serveVcs(host);
});
