// The home plugin on the server (target §21, "Home"): at its start it makes the home app the install's default, only
// while none is set (`Things.offerDefaultApp`: one write that checks and sets). A default once set never goes back to
// none, so an owner's choice is never replaced and the check is the record: no store of its own.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { Things } from "@earendil-works/p4/v1/server";
import { HomeApp } from "./contract.ts";
import { homePlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, homePlugin.id("default"), (self) => {
		// One pass at the start: a pass that fails runs again after its backoff.
		self.on(self.writable(true), async (_start, ctx) => {
			await (await ctx.get(Things, {})).offerDefaultApp({ app: HomeApp }, ctx);
		});
		return {};
	});
});
