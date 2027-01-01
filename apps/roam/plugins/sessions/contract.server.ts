// The sessions plugin's contract for server facets (`@earendil-works/pi-roam/v1/server/sessions`): what other plugins'
// server code uses of sessions, including optional cleanup after permanent session removal (`SessionRemoved`).

import { type Ctx, method, obj, type PiRoamPrincipal, type SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionDefaults } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";

/** A repeatable cleanup after worker removal and before the agent thing's rows are deleted. */
export type SessionRemovedStep = (session: SessionId, context: Ctx<PiRoamPrincipal>) => Promise<void>;

/** Cleanup steps in plugin order. A failure keeps the agent thing's rows and retries its deletion hook. */
export const SessionRemoved = sessionsPlugin.registry<SessionRemovedStep, readonly SessionRemovedStep[]>("removed", {
	version: 1,
});

export { modelOfferedCheck } from "./choice-checks.ts";

/** The session defaults in effect at a place, for trusted server code: no caller is checked. */
export const NearestDefaults = sessionsPlugin.local("nearest-defaults", {
	version: 1,
	params: {},
	members: {
		/** What the nearest session defaults at or above `workspace` say now; the first values where there are none. */
		at: method(obj({ workspace: WorkspaceId }), SessionDefaults),
	},
});

/** What the nearest session defaults at or above `workspace` say now, read as the server. */
export async function nearestDefaults(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<SessionDefaults> {
	return (await ctx.get(NearestDefaults, {})).at({ workspace }, ctx);
}
