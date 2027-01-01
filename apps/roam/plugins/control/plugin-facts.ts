// What other plugins' server code asks of the plugins on this Pi (`PluginFacts`): whether a session's agents may act on
// This device, the server's machine, and how each plugin folder stands. Other plugins ask the running plugin for it, so
// a change here reaches plugins built long ago.

import { callerKeyOf } from "@earendil-works/pi-roam/v1";
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineRules } from "@earendil-works/pi-roam/v1/server/environments";
import type { PluginFacts } from "./contract.server.ts";
import { inputsNow } from "./plugin-list.ts";
import { entryState } from "./plugin-states.ts";

/** The functions `PluginFacts` hands out. */
export const PLUGIN_FACTS: PluginFacts = {
	agentsHoldWork: async (session, ctx) => {
		const machine = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
		if (machine === "") return false;
		const caller = { kind: "agent", session } as const;
		const things = await ctx.get(Things, {});
		// A session's id is its workspace's.
		const answer = await things.answerOf({ workspace: session, thing: machine, callerKey: callerKeyOf(caller) }, ctx);
		// No machine now, also while the environments plugin is off: nothing to ask its rule, which isn't there.
		if (answer?.implements !== Machine.name) return false;
		const at = { workspace: session, machine, caller };
		return (await (await ctx.registry(MachineRules)).value.decide(at, ctx)).kind === "use";
	},
	states: async (ctx) => {
		const inputs = await inputsNow((await ctx.registry(ServerRuntime)).value, ctx);
		return (row) => entryState(row, inputs);
	},
};
