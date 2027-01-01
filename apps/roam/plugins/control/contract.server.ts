// The control plugin's server contract (`@earendil-works/pi-roam/v1/server/control`): what it says of this Pi's plugins,
// and of who may act on the machine they run on.

import type { Ctx, PluginRow, SessionId } from "@earendil-works/pi-roam/v1";
import type { PluginEntryState } from "./contract.ts";
import { controlPlugin } from "./plugin.ts";

/** These are the running plugin's functions, whatever plugin asks. */
export type PluginFacts = {
	/**
	 * Whether `session`'s agents hold Work on This device, the server's machine (the power of a shell there: `pi-roam
	 * apply`, `pi-roam restart`, its files' paths), asked now: a role taken back answers no at the next call.
	 */
	agentsHoldWork(session: SessionId, ctx: Ctx): Promise<boolean>;
	/**
	 * How each plugin folder stands, by the rule the Plugins page's rows use: a function of a row of
	 * `ServerRuntime`'s `plugins.rows()`, over what the Pi says at this call.
	 */
	states(ctx: Ctx): Promise<(row: PluginRow) => PluginEntryState>;
};

/**
 * Facts of this Pi's plugins for other plugins' server code (see the type): `self.registry(PluginFacts)` in an object,
 * `ctx.registry(PluginFacts)` in a call. Read `.value` at each use: a function kept from it is the old one once this
 * plugin is updated.
 */
export const PluginFacts = controlPlugin.registry<never, PluginFacts>("plugin-facts", { version: 1 });
