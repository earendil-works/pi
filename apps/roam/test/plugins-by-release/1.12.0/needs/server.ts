// Written for 1.12.0 and never changed: it reads `needs` of version 1's details and `sources` of version 1's update,
// which version 2 has no more, and calls `SignIns`, which only gained members.
import { defineFacet, type PluginPath } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Needs } from "./contract.ts";

export default defineFacet((host) => {
	host.serve(Needs, () => ({
		asked: async () => `${ControlPlugins.version} ${ControlPlugins.fingerprint}, ${SignIns.version}`,
		details: async ({ plugin, root }, ctx) => {
			const plugins = await ctx.get(ControlPlugins, {});
			const { needs } = await plugins.details({ plugin: plugin as PluginPath, root }, ctx);
			return needs.length === 0 ? "nothing" : needs.join(", ");
		},
		update: async (_args, ctx) => {
			const plugins = await ctx.get(ControlPlugins, {});
			const { sources } = await plugins.update({}, ctx);
			return `${sources.length} updated`;
		},
		signIn: async (_args, ctx) => {
			const signIns = await ctx.get(SignIns, {});
			return String(await signIns.verify("no such token", ctx));
		},
	}));
});
