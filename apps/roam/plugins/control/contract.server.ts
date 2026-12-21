// The control plugin's server contract (`@earendil-works/pi-roam/v1/server/control`): the one check of whether a session's
// agents may act on This device, the server's machine, for every server facet that gives them its power or its paths;
// and the one rule of how a plugin folder stands, for every server reader of the plugins' rows.

import type { Ctx, PiRoamPrincipal, SessionId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { machineAnswer, machineAvailable } from "@earendil-works/pi-roam/v1/server/environments";

// A row's state by the rule the Plugins page's rows use, from `ServerRuntime.plugins`' marks, failures, applied and owed.
export { type EntryInputs, entryState } from "./plugin-states.ts";

/**
 * Whether `session`'s agents hold Work on This device (the power of a shell there: `pi-roam apply`, `pi-roam restart`,
 * its files' paths), asked now: a role taken back answers no at the next call.
 */
export async function agentsHoldWork(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "") return false;
	const agents = { kind: "agent", session } as const;
	// A session's id is its workspace's.
	return machineAvailable(agents, await machineAnswer(await ctx.get(Things, {}), session, device, agents, ctx));
}
