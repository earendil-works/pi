// Written for 1.12.0 and never changed: an object that holds the sign-ins, version 1, as long as it lives, and a step
// kept in another plugin's registry that reaches them.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { AtServer } from "./contract.ts";
import { everywherePlugin } from "./plugin.ts";

export default defineFacet((host) => {
	host.serve(AtServer, () => ({
		asked: async (_args, ctx) => {
			const signIns = await ctx.get(SignIns, {});
			return `SignIns ${SignIns.version}: ${await signIns.verify("no such token", ctx)}`;
		},
	}));
	contribute(host, everywherePlugin.id("forget"), (self) => {
		const signIns = self.get(SignIns, {});
		self.contribute(SessionRemoved, async (_session, ctx) => void (await signIns.verify("no such token", ctx)));
	});
});
